import {
  findLookupInput,
  listLookups,
  listUnansweredRows,
  recordRecoverySend,
  recordSend,
  recoverLookup,
  releaseLookup,
  settleLookup,
} from '@swift-wing/database';
import type { SavedLookup } from '@swift-wing/database';
import { isLookupEndpointId } from '@swift-wing/enrichment';
import type { EnrichmentOutput, LookupEndpointId } from '@swift-wing/enrichment';
import { hashLookupInput } from '@swift-wing/enrichment/treg';
import type { FoundValue, TregOutcome } from '@swift-wing/enrichment/treg';
import { isStoreField } from '@swift-wing/shared';
import { concludeLookup } from './conclude-lookup.ts';
import { keepAlive } from './keep-alive.ts';
import type { LookupContext } from './lookup-context.ts';
import type { RunInput } from './run-steps.ts';
import {
  describeAnswer,
  isRefusal,
  settleOutcome,
  settleUnknown,
} from './settle-outcome-activities.ts';
import { settleRow } from './settle-row.ts';

type RepeatableLookup = SavedLookup & {
  endpointId: LookupEndpointId;
  output: EnrichmentOutput;
};

const batchSize = 25;
const longestWaitMs = 5000;

function isRepeatable(lookup: SavedLookup): lookup is RepeatableLookup {
  const { endpointId, inputHash, inputs, output } = lookup;
  return (
    isLookupEndpointId(endpointId) &&
    !isStoreField(output) &&
    hashLookupInput(endpointId, inputs) === inputHash
  );
}

async function inBatches<Item>(items: readonly Item[], work: (item: Item) => Promise<void>) {
  let failure: { error: unknown } | undefined;
  const workSafely = async (item: Item) => {
    try {
      await work(item);
    } catch (error) {
      failure ??= { error };
    }
  };
  for (let start = 0; start < items.length; start += batchSize) {
    await Promise.all(items.slice(start, start + batchSize).map(workSafely));
  }
  if (failure !== undefined) {
    throw failure.error;
  }
}

function waitFor(milliseconds: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, Math.min(milliseconds, longestWaitMs));
  });
}

function repeat({ source }: LookupContext, { workspaceId }: RunInput, lookup: RepeatableLookup) {
  const { endpointId, inputs, lookupId, output, reservedMicros, costMicros } = lookup;
  return source.treg.lookUp({
    workspaceId,
    lookupId,
    endpointId,
    output,
    inputs,
    maximumMicros: Math.max(reservedMicros, costMicros ?? 0),
  });
}

async function finishLookup(context: LookupContext, run: RunInput, lookup: SavedLookup) {
  const { database, now, source } = context;
  const { endpointId, lookupId, rowId, unansweredSends } = lookup;
  const reference = { ...run, lookupId, rowId };
  if (unansweredSends === 0) {
    await releaseLookup(database, { ...reference, rateLimitedUntil: null });
    return;
  }
  const sentBefore = { ...reference, endpointId, sendCount: 0 };
  if (!isRepeatable(lookup)) {
    await settleUnknown(context, sentBefore, { failureReason: 'timed_out' });
    return;
  }
  for (;;) {
    const permission = await recordSend(database, {
      ...reference,
      at: now(),
      tokenFingerprint: source.tokenFingerprint,
    });
    if (permission.kind !== 'send') {
      await settleUnknown(context, sentBefore, { failureReason: 'timed_out' });
      return;
    }
    const outcome = await repeat(context, run, lookup);
    const sent = { ...sentBefore, sendCount: permission.sendCount };
    const settled = await settleOutcome(context, sent, outcome);
    if (settled.kind !== 'wait') {
      return;
    }
    await waitFor(settled.milliseconds);
  }
}

export async function finishOpenLookups(context: LookupContext, run: RunInput): Promise<void> {
  const open = await listLookups(context.database, { ...run, status: 'in_progress' });
  await keepAlive(inBatches(open, (lookup) => finishLookup(context, run, lookup)));
}

export async function closeOpenLookups(
  { database }: Pick<LookupContext, 'database'>,
  run: RunInput,
): Promise<void> {
  const open = await listLookups(database, { ...run, status: 'in_progress' });
  await inBatches(open, async ({ lookupId, rowId, unansweredSends }) => {
    const reference = { ...run, lookupId, rowId };
    await (unansweredSends === 0
      ? releaseLookup(database, { ...reference, rateLimitedUntil: null })
      : settleLookup(database, {
          ...reference,
          answer: { status: 'unknown', failureReason: 'timed_out' },
        }));
  });
}

async function askAgain(
  context: LookupContext,
  run: RunInput,
  lookup: RepeatableLookup,
): Promise<TregOutcome<FoundValue> | undefined> {
  const { database, now, source } = context;
  const { endpointId, inputs, lookupId, output, tregCallId } = lookup;
  if (tregCallId !== null) {
    return source.treg.recoverCall({ tregCallId, endpointId, output, inputs });
  }
  const { tokenFingerprint } = source;
  const isAllowed = await recordRecoverySend(database, {
    ...run,
    lookupId,
    at: now(),
    tokenFingerprint,
  });
  return isAllowed ? repeat(context, run, lookup) : undefined;
}

function readDefinitiveAnswer(outcome: TregOutcome<FoundValue> | undefined) {
  switch (outcome?.kind) {
    case 'found':
    case 'not_found':
    case 'failed_final':
      return isRefusal(outcome) ? undefined : describeAnswer(outcome);
    default:
      return undefined;
  }
}

async function recoverOne(context: LookupContext, run: RunInput, lookup: SavedLookup) {
  if (!isRepeatable(lookup)) {
    return;
  }
  const { database } = context;
  const { lookupId } = lookup;
  const answer = readDefinitiveAnswer(await askAgain(context, run, lookup));
  if (answer === undefined || !(await recoverLookup(database, { ...run, lookupId, answer }))) {
    return;
  }
  for (const row of await listUnansweredRows(database, { ...run, lookupId })) {
    const step = { ...run, ...row };
    const requireVerified = (await findLookupInput(database, step))?.requireVerified ?? false;
    await concludeLookup(database, step, { lookupId, requireVerified });
    await settleRow(database, { ...run, rowId: row.rowId, pass: row.pass, isBroken: false });
  }
}

export async function recoverLookups(context: LookupContext, run: RunInput): Promise<void> {
  const unknown = await listLookups(context.database, { ...run, status: 'unknown' });
  await keepAlive(inBatches(unknown, (lookup) => recoverOne(context, run, lookup)));
}
