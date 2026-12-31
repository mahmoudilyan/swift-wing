import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  not,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { isStoreField, readDomain } from '@swift-wing/shared';
import type { ColumnOutput } from '@swift-wing/shared';
import type { Database, Transaction } from '../create-database.ts';
import {
  lookups,
  runCells,
  runs,
  sheetColumns,
  sheetRows,
  waterfallInputs,
  waterfallVersions,
} from '../schema/index.ts';
import { lockCredits } from './credits.ts';
import type { Credits } from './credits.ts';
import { isHeldBack } from './refused-lookups.ts';
import { listUsableSteps, readRun } from './run-engine.ts';
import type { RunReference } from './run-reference.ts';
import { isWaitingForAnswer } from './run-retries.ts';
import { lockRun } from './run-status.ts';
import { usageMonth } from './usage.ts';

export type TakeRowsRequest = RunReference & {
  openRowIds: readonly string[];
  limit: number;
  at: Date;
};

export type TakenRow = { rowId: string; pass: number; needsDomain: boolean };

export type TakenRows =
  | { kind: 'rows'; rows: TakenRow[]; positions: number[] }
  | { kind: 'wait' | 'not_running' }
  | { kind: 'done'; revision: number }
  | {
      kind: 'blocked';
      reason: 'spending_limit' | 'workspace_allowance' | 'service_unavailable';
      revision: number;
    };

type Taking = TakeRowsRequest & { isWaiting: boolean };
type Candidate = { rowId: string; isDeleted: boolean; neededMicros: number };
type Room = { runMicros: number | null; monthMicros: number | null };

const batchSize = 200;

function readRoom(
  run: { spendingLimitMicros: number | null; spentMicros: number; reservedMicros: number },
  credits: Credits,
): Room {
  const left = (limit: number | null, used: { spentMicros: number; reservedMicros: number }) =>
    limit === null ? null : limit - used.spentMicros - used.reservedMicros;
  return {
    runMicros: left(run.spendingLimitMicros, run),
    monthMicros: left(credits.allowanceMicros, credits),
  };
}

function smallestRoom({ runMicros, monthMicros }: Room) {
  return Math.min(runMicros ?? Number.MAX_SAFE_INTEGER, monthMicros ?? Number.MAX_SAFE_INTEGER);
}

function isUnfinished({ runId, openRowIds }: TakeRowsRequest) {
  return and(
    eq(runCells.runId, runId),
    openRowIds.length > 0 ? notInArray(runCells.rowId, [...openRowIds]) : undefined,
  );
}

function isAskable(transaction: Transaction, request: Taking) {
  return and(
    isUnfinished(request),
    request.isWaiting ? not(sql`(${isHeldBack(transaction)})`) : undefined,
  );
}

function listCandidates(
  transaction: Transaction,
  filter: SQL | undefined,
  { firstPriceMicros, limit }: { firstPriceMicros: number; limit: number },
): Promise<Candidate[]> {
  return transaction
    .select({
      rowId: runCells.rowId,
      isDeleted: sql`${sheetRows.deletedAt} is not null`.mapWith(Boolean),
      neededMicros: sql`coalesce(${runCells.neededMicros}, ${firstPriceMicros})`.mapWith(Number),
    })
    .from(runCells)
    .innerJoin(sheetRows, eq(sheetRows.id, runCells.rowId))
    .where(filter)
    .orderBy(asc(runCells.ordinal), asc(runCells.rowId))
    .limit(limit);
}

async function skipDeletedRows(
  transaction: Transaction,
  runId: string,
  candidates: readonly Candidate[],
) {
  const rowIds = candidates.flatMap(({ isDeleted, rowId }) => (isDeleted ? [rowId] : []));
  if (rowIds.length > 0) {
    await transaction
      .update(runCells)
      .set({ status: 'skipped', changedAt: sql`clock_timestamp()` })
      .where(and(eq(runCells.runId, runId), inArray(runCells.rowId, rowIds)));
  }
}

function listStartedRows(transaction: Transaction, request: Taking) {
  const openLookups = transaction
    .select({ rowId: lookups.ownerRowId })
    .from(lookups)
    .where(and(eq(lookups.runId, request.runId), eq(lookups.status, 'in_progress')));
  return listCandidates(
    transaction,
    and(
      isAskable(transaction, request),
      or(
        eq(runCells.status, 'running'),
        and(eq(runCells.status, 'queued'), inArray(runCells.rowId, openLookups)),
      ),
    ),
    { firstPriceMicros: 0, limit: request.limit },
  );
}

function pickFitting(candidates: readonly Candidate[], room: number, limit: number) {
  const picked: string[] = [];
  let left = room;
  for (const { isDeleted, neededMicros, rowId } of candidates) {
    if (!isDeleted && neededMicros <= left && picked.length < limit) {
      picked.push(rowId);
      left -= neededMicros;
    }
  }
  return picked;
}

async function listQueuedRows(
  transaction: Transaction,
  request: Taking,
  { firstPriceMicros, room, limit }: { firstPriceMicros: number; room: number; limit: number },
): Promise<string[]> {
  const queued = and(isAskable(transaction, request), eq(runCells.status, 'queued'));
  const needed = sql`coalesce(${runCells.neededMicros}, ${firstPriceMicros})`;
  for (;;) {
    const candidates = await listCandidates(
      transaction,
      and(queued, or(isNotNull(sheetRows.deletedAt), lte(needed, room))),
      { firstPriceMicros, limit: batchSize },
    );
    await skipDeletedRows(transaction, request.runId, candidates);
    const picked = pickFitting(candidates, room, limit);
    if (picked.length > 0 || candidates.length < batchSize) {
      return picked;
    }
  }
}

async function openRows(
  transaction: Transaction,
  { runId }: RunReference,
  { rowIds, versionId, output }: { rowIds: string[]; versionId: string; output: ColumnOutput },
): Promise<TakenRow[]> {
  const value = sql`${sheetRows.values} ->> ${sheetColumns.key}::text`;
  const inputs = transaction
    .select({
      inputs: sql`coalesce(jsonb_object_agg(${waterfallInputs.name}, ${value})
        filter (where trim(${value}) <> ''), '{}'::jsonb)`,
    })
    .from(waterfallInputs)
    .innerJoin(
      sheetColumns,
      and(eq(sheetColumns.id, waterfallInputs.columnId), isNull(sheetColumns.deletedAt)),
    )
    .innerJoin(sheetRows, eq(sheetRows.id, runCells.rowId))
    .where(eq(waterfallInputs.versionId, versionId));
  const taken = await transaction
    .update(runCells)
    .set({
      status: 'running',
      inputs: sql`coalesce(${runCells.inputs}, (${inputs}))`,
      changedAt: sql`clock_timestamp()`,
    })
    .where(and(eq(runCells.runId, runId), inArray(runCells.rowId, rowIds)))
    .returning({
      rowId: runCells.rowId,
      pass: runCells.pass,
      ordinal: runCells.ordinal,
      inputs: runCells.inputs,
    });
  return taken
    .sort((left, right) => left.ordinal - right.ordinal)
    .map(({ inputs: frozen, pass, rowId }) => ({
      rowId,
      pass,
      needsDomain:
        output !== 'company_domain' &&
        !isStoreField(output) &&
        frozen?.['company'] !== undefined &&
        readDomain(frozen['domain'] ?? '') === undefined,
    }));
}

async function hasUnfinishedRows(transaction: Transaction, filter: SQL | undefined) {
  const [unfinished] = await transaction
    .select({ rowId: runCells.rowId })
    .from(runCells)
    .where(and(filter, inArray(runCells.status, ['queued', 'running'])))
    .limit(1);
  return unfinished !== undefined;
}

function explainBlock({ monthMicros }: Room, neededMicros: number) {
  return monthMicros !== null && neededMicros > monthMicros
    ? 'workspace_allowance'
    : 'spending_limit';
}

async function findSmallestNeed(
  transaction: Transaction,
  request: Taking,
  firstPriceMicros: number,
) {
  const [smallest] = await transaction
    .select({
      micros: sql`min(coalesce(${runCells.neededMicros}, ${firstPriceMicros}))`.mapWith(Number),
    })
    .from(runCells)
    .where(and(isAskable(transaction, request), eq(runCells.status, 'queued')));
  return smallest?.micros ?? firstPriceMicros;
}

async function readRunMoney(transaction: Transaction, runId: string) {
  const [run] = await transaction
    .select({
      versionId: runs.versionId,
      output: waterfallVersions.output,
      spendingLimitMicros: runs.spendingLimitMicros,
      spentMicros: runs.spentMicros,
      reservedMicros: runs.reservedMicros,
    })
    .from(runs)
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .where(eq(runs.id, runId));
  if (run === undefined) {
    throw new Error('The run does not exist');
  }
  return run;
}

async function pickRows(
  transaction: Transaction,
  request: Taking,
  { firstPriceMicros, room }: { firstPriceMicros: number | undefined; room: Room },
) {
  const started = await listStartedRows(transaction, request);
  const limit = request.limit - started.length;
  const queued =
    firstPriceMicros === undefined || limit <= 0
      ? []
      : await listQueuedRows(transaction, request, {
          firstPriceMicros,
          limit,
          room: smallestRoom(room),
        });
  return [...started.map(({ rowId }) => rowId), ...queued];
}

async function explainNoRows(
  transaction: Transaction,
  request: Taking,
  {
    firstPriceMicros,
    revision,
    room,
  }: { firstPriceMicros: number | undefined; revision: number; room: Room },
): Promise<TakenRows> {
  if (request.openRowIds.length > 0) {
    return { kind: 'wait' };
  }
  if (!(await hasUnfinishedRows(transaction, isUnfinished(request)))) {
    return { kind: 'done', revision };
  }
  const isOutOfReach =
    firstPriceMicros === undefined ||
    !(await hasUnfinishedRows(transaction, isAskable(transaction, request)));
  const reason = isOutOfReach
    ? 'service_unavailable'
    : explainBlock(room, await findSmallestNeed(transaction, request, firstPriceMicros));
  return { kind: 'blocked', reason, revision };
}

async function limitToOneTry(transaction: Transaction, request: TakeRowsRequest): Promise<Taking> {
  const isWaiting = await isWaitingForAnswer(transaction, request.runId);
  const limit = isWaiting ? Math.max(0, 1 - request.openRowIds.length) : request.limit;
  return { ...request, isWaiting, limit };
}

export function takeRows(database: Database, wanted: TakeRowsRequest): Promise<TakenRows> {
  const { at, runId, workspaceId } = wanted;
  return database.transaction(async (transaction): Promise<TakenRows> => {
    if ((await readRun(transaction, wanted))?.status !== 'running') {
      return { kind: 'not_running' };
    }
    const credits = await lockCredits(transaction, { workspaceId, month: usageMonth(at) });
    await lockRun(transaction, runId);
    const state = await readRun(transaction, wanted);
    if (state?.status !== 'running') {
      return { kind: 'not_running' };
    }
    const request = await limitToOneTry(transaction, wanted);
    const steps = await listUsableSteps(transaction, runId);
    const firstPriceMicros = steps.at(0)?.priceMicros;
    const run = await readRunMoney(transaction, runId);
    const room = readRoom(run, credits);
    const rowIds = await pickRows(transaction, request, { firstPriceMicros, room });
    if (rowIds.length === 0) {
      return explainNoRows(transaction, request, {
        firstPriceMicros,
        room,
        revision: state.revision,
      });
    }
    const rows = await openRows(transaction, request, { ...run, rowIds });
    return { kind: 'rows', rows, positions: steps.map(({ position }) => position) };
  });
}
