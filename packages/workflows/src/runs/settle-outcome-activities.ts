import {
  findLookup,
  maximumSends,
  recordRefusedSend,
  releaseLookup,
  settleLookup,
  skipEndpoint,
} from '@swift-wing/database';
import type { LookupAnswer } from '@swift-wing/database';
import { sourceUnavailable } from '@swift-wing/enrichment';
import type { FoundValue, TregOutcome } from '@swift-wing/enrichment/treg';
import { ApplicationFailure } from '@temporalio/activity';
import type { LookupContext } from './lookup-context.ts';
import type { StepResult } from './run-steps.ts';

export type SentLookup = {
  workspaceId: string;
  runId: string;
  rowId: string;
  lookupId: string;
  endpointId: string;
  sendCount: number;
};

export type Settled = StepResult | { kind: 'closed' };
type Outcome<Kind extends TregOutcome<FoundValue>['kind']> = Extract<
  TregOutcome<FoundValue>,
  { kind: Kind }
>;
type AnsweredKind = 'found' | 'not_found' | 'failed_final';

const dayMs = 24 * 60 * 60 * 1000;
const refusals: ReadonlySet<string> = new Set([sourceUnavailable, 'source_error']);

function referTo({ lookupId, rowId, runId, workspaceId }: SentLookup) {
  return { workspaceId, runId, lookupId, rowId };
}

function describeValue(
  outcome: Outcome<AnsweredKind>,
): Pick<LookupAnswer, 'status' | 'value' | 'verification' | 'facts' | 'failureReason'> {
  switch (outcome.kind) {
    case 'found': {
      const { facts, value, verification } = outcome.value;
      return {
        status: 'found',
        value,
        ...(verification === null ? {} : { verification }),
        ...(facts === undefined ? {} : { facts }),
      };
    }
    case 'not_found':
      return {
        status: 'not_found',
        ...(outcome.facts === undefined ? {} : { facts: outcome.facts }),
      };
    case 'failed_final':
      return {
        status: outcome.reason === 'rejected' ? 'not_found' : 'failed',
        failureReason: outcome.reason,
      };
  }
}

export function describeAnswer(outcome: Outcome<AnsweredKind>): LookupAnswer {
  const { charge, trace } = outcome;
  return {
    ...describeValue(outcome),
    costMicros: charge.micros,
    costSource: charge.source,
    ...(trace.servedVia === null ? {} : { servedVia: trace.servedVia }),
    ...(trace.tregCallId === null ? {} : { tregCallId: trace.tregCallId }),
  };
}

export async function settleUnknown(
  { database }: LookupContext,
  lookup: SentLookup,
  { failureReason, tregCallId }: { failureReason: string; tregCallId?: string | null },
): Promise<Settled> {
  await settleLookup(database, {
    ...referTo(lookup),
    answer: {
      status: 'unknown',
      failureReason,
      ...(typeof tregCallId === 'string' ? { tregCallId } : {}),
    },
  });
  return { kind: 'closed' };
}

async function mayHaveBeenCharged({ database }: LookupContext, lookup: SentLookup) {
  const saved = await findLookup(database, referTo(lookup));
  return (saved?.unansweredSends ?? 0) > 1;
}

async function giveBack(
  { database }: LookupContext,
  lookup: SentLookup,
  rateLimitedUntil: Date | null,
) {
  const reference = { ...referTo(lookup), rateLimitedUntil };
  if (!(await releaseLookup(database, reference))) {
    await recordRefusedSend(database, { ...reference, countsAsSend: false });
  }
}

export function isRefusal(outcome: Outcome<AnsweredKind>) {
  return outcome.kind === 'failed_final' && refusals.has(outcome.reason);
}

async function settleUnavailable(
  context: LookupContext,
  lookup: SentLookup,
  outcome: Outcome<'failed_final'>,
): Promise<Settled> {
  const { database, log } = context;
  const { endpointId, runId, workspaceId } = lookup;
  log('error', 'A provider is not available and is left out of a run', { endpointId, runId });
  const leftCount = await skipEndpoint(database, { workspaceId, runId, endpointId });
  if (leftCount === 0) {
    await giveBack(context, lookup, null);
    return { kind: 'blocked', reason: 'service_unavailable' };
  }
  await settleLookup(database, { ...referTo(lookup), answer: describeAnswer(outcome) });
  return { kind: 'closed' };
}

async function settleAnswered(
  context: LookupContext,
  lookup: SentLookup,
  outcome: Outcome<AnsweredKind>,
): Promise<Settled> {
  if (isRefusal(outcome) && (await mayHaveBeenCharged(context, lookup))) {
    return settleUnknown(context, lookup, { failureReason: 'timed_out' });
  }
  if (outcome.kind === 'failed_final' && outcome.reason === sourceUnavailable) {
    return settleUnavailable(context, lookup, outcome);
  }
  if (isRefusal(outcome)) {
    const { endpointId, runId } = lookup;
    context.log('error', 'The data source refused a lookup', { endpointId, runId });
  }
  await settleLookup(context.database, { ...referTo(lookup), answer: describeAnswer(outcome) });
  return { kind: 'closed' };
}

async function settleRefused(
  context: LookupContext,
  lookup: SentLookup,
  { countsAsSend, retryAfterMs }: Outcome<'failed_retryable'>,
): Promise<Settled> {
  const { database, now } = context;
  const rateLimitedUntil = new Date(now().getTime() + retryAfterMs);
  const wait = { kind: 'wait', milliseconds: retryAfterMs } as const;
  if (!countsAsSend) {
    await giveBack(context, lookup, rateLimitedUntil);
    return wait;
  }
  const state = await recordRefusedSend(database, {
    ...referTo(lookup),
    countsAsSend,
    rateLimitedUntil,
  });
  if (state === undefined) {
    return { kind: 'closed' };
  }
  if (state.sendCount < maximumSends) {
    return wait;
  }
  if (state.unansweredSends > 0) {
    return settleUnknown(context, lookup, { failureReason: 'timed_out' });
  }
  await settleLookup(database, {
    ...referTo(lookup),
    answer: { status: 'failed', costMicros: 0, failureReason: 'provider_failed' },
  });
  return { kind: 'closed' };
}

function settleUnanswered(
  context: LookupContext,
  lookup: SentLookup,
  { mayRepeat, reason, trace }: Outcome<'unknown_charge'>,
): Promise<Settled> {
  if (mayRepeat && lookup.sendCount < maximumSends) {
    throw ApplicationFailure.retryable('A lookup got no answer', 'NoAnswer');
  }
  return settleUnknown(context, lookup, {
    failureReason: mayRepeat ? 'timed_out' : reason,
    tregCallId: trace.tregCallId,
  });
}

async function settleAccountProblem(
  context: LookupContext,
  lookup: SentLookup,
  { retryAt, scope }: Outcome<'account_problem'>,
): Promise<Settled> {
  if (scope === 'server') {
    await giveBack(context, lookup, null);
    return { kind: 'blocked', reason: 'service_unavailable' };
  }
  const now = context.now().getTime();
  const tomorrow = new Date((Math.floor(now / dayMs) + 1) * dayMs);
  await giveBack(context, lookup, retryAt ?? tomorrow);
  return { kind: 'blocked', reason: 'workspace_allowance' };
}

export function settleOutcome(
  context: LookupContext,
  lookup: SentLookup,
  outcome: TregOutcome<FoundValue>,
): Promise<Settled> {
  switch (outcome.kind) {
    case 'found':
    case 'not_found':
    case 'failed_final':
      return settleAnswered(context, lookup, outcome);
    case 'failed_retryable':
      return settleRefused(context, lookup, outcome);
    case 'unknown_charge':
      return settleUnanswered(context, lookup, outcome);
    case 'account_problem':
      return settleAccountProblem(context, lookup, outcome);
  }
}
