import {
  findLookup,
  findLookupInput,
  recordSend,
  releaseLookup,
  reserveLookup,
  saveAttemptOutcome,
  settleLookup,
  skipEndpoint,
} from '@swift-wing/database';
import type { LookupInput } from '@swift-wing/database';
import { findMissingInput, isLookupEndpointId } from '@swift-wing/enrichment';
import type { LookupEndpointId } from '@swift-wing/enrichment';
import { hashLookupInput } from '@swift-wing/enrichment/treg';
import { concludeLookup } from './conclude-lookup.ts';
import type { LookupContext } from './lookup-context.ts';
import { keepAlive } from './keep-alive.ts';
import type { StepInput, StepResult } from './run-steps.ts';
import { settleOutcome, settleUnknown } from './settle-outcome-activities.ts';
import type { Settled } from './settle-outcome-activities.ts';

type KnownInput = LookupInput & { endpointId: LookupEndpointId };

const sharedLookupWaitMs = 500;

function isKnown(input: LookupInput): input is KnownInput {
  return isLookupEndpointId(input.endpointId);
}

async function passOver(
  { database }: LookupContext,
  step: StepInput,
  { endpointId }: LookupInput,
): Promise<StepResult> {
  const { runId, workspaceId } = step;
  const leftCount = await skipEndpoint(database, { workspaceId, runId, endpointId });
  return leftCount === 0 ? { kind: 'blocked', reason: 'service_unavailable' } : { kind: 'next' };
}

async function refuseStep(
  { database }: LookupContext,
  step: StepInput,
  { endpointId, inputs, output, priceMicros, rowLimitMicros, spentMicros }: KnownInput,
): Promise<StepResult | undefined> {
  if (hashLookupInput(endpointId, inputs) === null) {
    const reason = findMissingInput(output, inputs);
    await saveAttemptOutcome(database, { ...step, outcome: 'missing_input', reason });
    return { kind: 'next' };
  }
  if (rowLimitMicros !== null && spentMicros + priceMicros > rowLimitMicros) {
    await saveAttemptOutcome(database, { ...step, outcome: 'over_row_limit' });
    return { kind: 'next' };
  }
  return undefined;
}

async function checkNewStep(
  context: LookupContext,
  step: StepInput,
  input: LookupInput,
): Promise<StepResult | undefined> {
  if (input.isDeleted) {
    return { kind: 'ended' };
  }
  if (input.isSkipped || !isKnown(input)) {
    return passOver(context, step, input);
  }
  return refuseStep(context, step, input);
}

async function sendLookup(
  context: LookupContext,
  step: StepInput,
  { input, lookupId }: { input: KnownInput; lookupId: string },
): Promise<Settled> {
  const { database, now, source } = context;
  const { rowId, runId, workspaceId } = step;
  const { endpointId, inputs, priceMicros } = input;
  const reference = { workspaceId, runId, rowId, lookupId };
  const permission = await recordSend(database, {
    ...reference,
    at: now(),
    tokenFingerprint: source.tokenFingerprint,
  });
  const sent = { ...reference, endpointId, sendCount: 0 };
  switch (permission.kind) {
    case 'closed':
      return { kind: 'closed' };
    case 'expired':
      return settleUnknown(context, sent, { failureReason: 'timed_out' });
    case 'unsent':
      await releaseLookup(database, { ...reference, rateLimitedUntil: null });
      return { kind: 'wait', milliseconds: 0 };
    case 'send': {
      const outcome = await keepAlive(
        source.treg.lookUp({
          workspaceId,
          lookupId,
          endpointId,
          inputs,
          maximumMicros: priceMicros,
        }),
      );
      return settleOutcome(context, { ...sent, sendCount: permission.sendCount }, outcome);
    }
  }
}

async function openLookup(
  context: LookupContext,
  step: StepInput,
  { input, lookupId }: { input: KnownInput; lookupId: string },
): Promise<StepResult> {
  const settled = await sendLookup(context, step, { input, lookupId });
  const { requireVerified } = input;
  return settled.kind === 'closed'
    ? concludeLookup(context.database, step, { lookupId, requireVerified })
    : settled;
}

async function reserveAndSend(
  context: LookupContext,
  step: StepInput,
  input: KnownInput,
): Promise<StepResult> {
  const { database, now, source } = context;
  const { endpointId, inputs, priceMicros, requireVerified } = input;
  const reservation = await reserveLookup(database, {
    ...step,
    endpointId,
    priceMicros,
    inputHash: hashLookupInput(endpointId, inputs) ?? '',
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
      return openLookup(context, step, { input, lookupId: reservation.lookupId });
  }
}

export async function lookUpStep(context: LookupContext, step: StepInput): Promise<StepResult> {
  const input = await findLookupInput(context.database, step);
  if (input === undefined) {
    return { kind: 'ended' };
  }
  const { attempt } = input;
  if (attempt === null || attempt.lookupStatus === 'waiting') {
    const refusal = await checkNewStep(context, step, input);
    if (refusal !== undefined) {
      return refusal;
    }
  } else if (attempt.lookupId === null) {
    return { kind: 'next' };
  }
  return isKnown(input) ? reserveAndSend(context, step, input) : closeStep(context, step);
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
