import {
  doNotContactReason,
  findLookup,
  findLookupInput,
  isRunLeadDoNotContact,
  recordSend,
  releaseLookup,
  reserveLookup,
  saveAttemptOutcome,
  settleLookup,
  skipEndpoint,
} from '@swift-wing/database';
import type { LookupInput } from '@swift-wing/database';
import { findMissingInput } from '@swift-wing/enrichment';
import { concludeLookup } from './conclude-lookup.ts';
import type { LookupContext } from './lookup-context.ts';
import { findLookupSource } from './lookup-source-activities.ts';
import type { LookupSource } from './lookup-source-activities.ts';
import { keepAlive } from './keep-alive.ts';
import type { StepInput, StepResult } from './run-steps.ts';
import { settleOutcome, settleUnknown } from './settle-outcome-activities.ts';
import type { Settled } from './settle-outcome-activities.ts';

type AskedInput = { input: LookupInput; asked: LookupSource };

const sharedLookupWaitMs = 500;

async function passOver(
  { database }: LookupContext,
  step: StepInput,
  { endpointId }: LookupInput,
): Promise<StepResult> {
  const { runId, workspaceId } = step;
  const leftCount = await skipEndpoint(database, { workspaceId, runId, endpointId });
  return leftCount === 0 ? { kind: 'blocked', reason: 'service_unavailable' } : { kind: 'next' };
}

async function holdBackPerson(
  database: LookupContext['database'],
  step: StepInput,
): Promise<StepResult | undefined> {
  const { rowId, runId, workspaceId } = step;
  if (!(await isRunLeadDoNotContact(database, { workspaceId, runId, rowId }))) {
    return undefined;
  }
  await saveAttemptOutcome(database, {
    ...step,
    outcome: 'opted_out',
    reason: doNotContactReason,
  });
  return { kind: 'ended' };
}

async function refuseStep(
  { database }: LookupContext,
  step: StepInput,
  { asked, input }: AskedInput,
): Promise<StepResult | undefined> {
  const { inputs, output, priceMicros, rowLimitMicros, spentMicros } = input;
  if (asked.inputHash === null) {
    const reason = findMissingInput(output, inputs);
    await saveAttemptOutcome(database, { ...step, outcome: 'missing_input', reason });
    return { kind: 'next' };
  }
  if (rowLimitMicros !== null && spentMicros + priceMicros > rowLimitMicros) {
    await saveAttemptOutcome(database, { ...step, outcome: 'over_row_limit' });
    return { kind: 'next' };
  }
  return output === 'personal_email' ? holdBackPerson(database, step) : undefined;
}

async function checkNewStep(
  context: LookupContext,
  step: StepInput,
  { asked, input }: { input: LookupInput; asked: LookupSource | undefined },
): Promise<StepResult | undefined> {
  if (input.isDeleted) {
    return { kind: 'ended' };
  }
  if (input.isSkipped || asked === undefined) {
    return passOver(context, step, input);
  }
  return refuseStep(context, step, { asked, input });
}

async function sendLookup(
  context: LookupContext,
  step: StepInput,
  { asked, input, lookupId }: AskedInput & { lookupId: string },
): Promise<Settled> {
  const { database, now, source } = context;
  const { rowId, runId, workspaceId } = step;
  const reference = { workspaceId, runId, rowId, lookupId };
  const permission = await recordSend(database, {
    ...reference,
    at: now(),
    tokenFingerprint: source.tokenFingerprint,
  });
  const sent = { ...reference, endpointId: input.endpointId, sendCount: 0 };
  switch (permission.kind) {
    case 'closed':
      return { kind: 'closed' };
    case 'expired':
      return settleUnknown(context, sent, { failureReason: 'timed_out' });
    case 'unsent':
      await releaseLookup(database, { ...reference, rateLimitedUntil: null });
      return { kind: 'wait', milliseconds: 0 };
    case 'send': {
      const outcome = await keepAlive(asked.ask({ workspaceId, lookupId }));
      return settleOutcome(context, { ...sent, sendCount: permission.sendCount }, outcome);
    }
  }
}

async function openLookup(
  context: LookupContext,
  step: StepInput,
  request: AskedInput & { lookupId: string },
): Promise<StepResult> {
  const settled = await sendLookup(context, step, request);
  const { requireVerified } = request.input;
  const { lookupId } = request;
  return settled.kind === 'closed'
    ? concludeLookup(context.database, step, { lookupId, requireVerified })
    : settled;
}

async function reserveAndSend(
  context: LookupContext,
  step: StepInput,
  { asked, input }: AskedInput,
): Promise<StepResult> {
  const { database, now, source } = context;
  const { endpointId, priceMicros, requireVerified } = input;
  const reservation = await reserveLookup(database, {
    ...step,
    endpointId,
    priceMicros,
    inputHash: asked.inputHash ?? '',
    tokenFingerprint: source.tokenFingerprint,
    at: now(),
  });
  switch (reservation.kind) {
    case 'wait':
      return { kind: 'wait', milliseconds: sharedLookupWaitMs };
    case 'no_room':
    case 'no_allowance':
      return { kind: 'no_room', neededMicros: priceMicros };
    case 'run_not_running':
      return { kind: 'run_not_running' };
    case 'not_found':
      return { kind: 'ended' };
    case 'closed':
      return concludeLookup(database, step, { lookupId: reservation.lookupId, requireVerified });
    case 'send':
    case 'repeat':
      return openLookup(context, step, { asked, input, lookupId: reservation.lookupId });
  }
}

export async function lookUpStep(context: LookupContext, step: StepInput): Promise<StepResult> {
  const input = await findLookupInput(context.database, step);
  if (input === undefined) {
    return { kind: 'ended' };
  }
  const { attempt } = input;
  const asked = findLookupSource(context, input);
  if (attempt === null || attempt.lookupStatus === 'waiting') {
    const refusal = await checkNewStep(context, step, { asked, input });
    if (refusal !== undefined) {
      return refusal;
    }
  } else if (attempt.lookupId === null) {
    return { kind: 'next' };
  }
  return asked === undefined
    ? closeStep(context, step)
    : reserveAndSend(context, step, { asked, input });
}

async function closeSentLookup({ database }: LookupContext, step: StepInput, lookupId: string) {
  const { rowId, runId, workspaceId } = step;
  const reference = { workspaceId, runId, rowId, lookupId };
  const lookup = await findLookup(database, reference);
  if (lookup?.status !== 'in_progress') {
    return;
  }
  await settleLookup(database, {
    ...reference,
    answer:
      lookup.unansweredSends > 0
        ? { status: 'unknown', failureReason: 'timed_out' }
        : { status: 'failed', costMicros: 0, failureReason: 'source_error' },
  });
}

export async function closeStep(context: LookupContext, step: StepInput): Promise<StepResult> {
  const input = await findLookupInput(context.database, step);
  const lookupId = input?.attempt?.lookupId;
  if (input === undefined || typeof lookupId !== 'string') {
    return { kind: 'broken' };
  }
  await closeSentLookup(context, step, lookupId);
  const { requireVerified } = input;
  const result = await concludeLookup(context.database, step, { lookupId, requireVerified });
  return result.kind === 'wait' ? { kind: 'broken' } : result;
}
