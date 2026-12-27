import { and, eq, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import type { Database, Transaction } from '../create-database.ts';
import {
  attempts,
  enrichedCells,
  lookups,
  runCells,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
} from '../schema/index.ts';
import type { SheetReference } from './lead-filters.ts';
import type { RunReference } from './run-reference.ts';
import { ownsRun } from './run-reference.ts';
import { changeRunStatus, finishedStatuses, lockRun } from './run-status.ts';
import type { RunStatus } from './run-status.ts';
import { isInputInUse } from './start-run.ts';

export type RetryRequest = RunReference & {
  rowIds?: readonly string[];
  acceptRepeatCharge: boolean;
};

export type RetryResult =
  | { status: 'retrying' | 'may_charge_again'; count: number }
  | { status: 'run_ended'; sheetId: string; columnId: string; rowIds: string[] }
  | {
      status: 'not_found' | 'nothing_failed' | 'run_stopping' | 'cells_in_use' | 'input_in_use';
    };

async function lockOwnedRun(transaction: Transaction, reference: RunReference) {
  const [owned] = await transaction
    .select({ sheetId: runs.sheetId })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(and(ownsRun(reference), isNull(sheets.deletedAt)));
  if (owned === undefined) {
    return undefined;
  }
  await transaction
    .select({ id: sheets.id })
    .from(sheets)
    .where(eq(sheets.id, owned.sheetId))
    .for('update');
  await lockRun(transaction, reference.runId);
  const [run] = await transaction
    .select({
      sheetId: runs.sheetId,
      versionId: runs.versionId,
      columnId: runs.columnId,
      kind: runs.kind,
      status: runs.status,
      revision: runs.revision,
      pauseReason: runs.pauseReason,
      limitMicros: runs.spendingLimitMicros,
      usedMicros: sql`${runs.spentMicros} + ${runs.reservedMicros}`.mapWith(Number),
      isColumnLive:
        sql`${sheetColumns.id} is not null and ${sheetColumns.deletedAt} is null`.mapWith(Boolean),
    })
    .from(runs)
    .leftJoin(sheetColumns, eq(sheetColumns.id, runs.columnId))
    .where(eq(runs.id, reference.runId));
  return run;
}

type LockedRun = NonNullable<Awaited<ReturnType<typeof lockOwnedRun>>>;

export function raiseRunLimit(
  database: Database,
  {
    revision,
    spendingLimitMicros,
    ...reference
  }: RunReference & { revision: number; spendingLimitMicros: number },
): Promise<'raised' | 'too_low' | 'changed'> {
  return database.transaction(async (transaction) => {
    const run = await lockOwnedRun(transaction, reference);
    if (run?.revision !== revision || run.pauseReason !== 'spending_limit') {
      return 'changed';
    }
    if (spendingLimitMicros <= Math.max(run.limitMicros ?? 0, run.usedMicros)) {
      return 'too_low';
    }
    await transaction.update(runs).set({ spendingLimitMicros }).where(eq(runs.id, reference.runId));
    const isStarted = await changeRunStatus(transaction, {
      ...reference,
      revision,
      from: 'paused',
      to: 'starting',
    });
    return isStarted ? 'raised' : 'changed';
  });
}

async function listFailedCells(
  transaction: Transaction,
  { rowIds, runId }: RetryRequest,
  columnId: string,
) {
  const mayHavePaid = sql`exists (select 1 from ${attempts}
    join ${lookups} on ${lookups.id} = ${attempts.lookupId}
    where ${attempts.runId} = ${runCells.runId} and ${attempts.rowId} = ${runCells.rowId}
      and ${attempts.pass} = ${runCells.pass} and ${lookups.status} = 'unknown')`;
  const isNotEditedSince = or(
    isNull(enrichedCells.editedAt),
    sql`${enrichedCells.editedAt} is not distinct from ${runCells.editedAt}`,
  );
  return transaction
    .select({ rowId: runCells.rowId, mayHavePaid: mayHavePaid.mapWith(Boolean) })
    .from(runCells)
    .innerJoin(sheetRows, and(eq(sheetRows.id, runCells.rowId), isNull(sheetRows.deletedAt)))
    .innerJoin(
      enrichedCells,
      and(
        eq(enrichedCells.rowId, runCells.rowId),
        eq(enrichedCells.columnId, columnId),
        eq(enrichedCells.runId, runId),
        eq(enrichedCells.status, 'error'),
      ),
    )
    .where(
      and(
        eq(runCells.runId, runId),
        eq(runCells.status, 'error'),
        rowIds === undefined ? isNotEditedSince : inArray(runCells.rowId, [...rowIds]),
      ),
    )
    .orderBy(runCells.rowId);
}

async function queueAgain(
  transaction: Transaction,
  { runId }: RunReference,
  { columnId, rowIds }: { columnId: string; rowIds: readonly string[] },
) {
  await transaction
    .update(runCells)
    .set({
      status: 'queued',
      pass: sql`${runCells.pass} + 1`,
      inputs: null,
      neededMicros: null,
      heldColumnId: columnId,
      editedAt: sql`(select ${enrichedCells.editedAt} from ${enrichedCells}
        where ${enrichedCells.rowId} = ${runCells.rowId} and ${enrichedCells.columnId} = ${columnId}::uuid)`,
      changedAt: sql`clock_timestamp()`,
    })
    .where(
      and(eq(runCells.runId, runId), sql`${runCells.rowId} = any(${sql.param(rowIds)}::uuid[])`),
    );
}

async function reopenRun(
  transaction: Transaction,
  { runId }: RunReference,
  { revision, status }: LockedRun,
) {
  await transaction
    .update(runs)
    .set({
      revision: revision + 1,
      ...(status === 'finished' ? { status: 'starting', finishedAt: null } : {}),
    })
    .where(eq(runs.id, runId));
}

const stoppingStatuses: readonly RunStatus[] = ['stopping', 'ending'];

type RetryableRun = LockedRun & { columnId: string };

async function findRetryableRun(
  transaction: Transaction,
  request: RetryRequest,
): Promise<RetryableRun | 'not_found' | 'run_stopping'> {
  const run = await lockOwnedRun(transaction, request);
  if (run?.kind !== 'full' || run.columnId === null || !run.isColumnLive) {
    return 'not_found';
  }
  return stoppingStatuses.includes(run.status)
    ? 'run_stopping'
    : { ...run, columnId: run.columnId };
}

async function takeBack(
  transaction: Transaction,
  request: RetryRequest,
  { rowIds, run }: { rowIds: string[]; run: RetryableRun },
): Promise<RetryResult> {
  const { columnId, sheetId, status, versionId } = run;
  if (status === 'ended') {
    return { status: 'run_ended', sheetId, columnId, rowIds };
  }
  if (
    status === 'finished' &&
    (await isInputInUse(transaction, { versionId, kind: 'full' }, { sheetId, columnId }))
  ) {
    return { status: 'input_in_use' };
  }
  await queueAgain(transaction, request, { columnId, rowIds });
  await reopenRun(transaction, request, run);
  return { status: 'retrying', count: rowIds.length };
}

async function retryIn(transaction: Transaction, request: RetryRequest): Promise<RetryResult> {
  const run = await findRetryableRun(transaction, request);
  if (typeof run === 'string') {
    return { status: run };
  }
  const failed = await listFailedCells(transaction, request, run.columnId);
  if (failed.length === 0) {
    return { status: 'nothing_failed' };
  }
  const paidCount = failed.filter(({ mayHavePaid }) => mayHavePaid).length;
  if (paidCount > 0 && !request.acceptRepeatCharge) {
    return { status: 'may_charge_again', count: paidCount };
  }
  return takeBack(transaction, request, { run, rowIds: failed.map(({ rowId }) => rowId) });
}

export async function retryFailedCells(
  database: Database,
  request: RetryRequest,
): Promise<RetryResult> {
  try {
    return await database.transaction((transaction) => retryIn(transaction, request));
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof DatabaseError && cause.constraint === 'run_cells_one_unfinished_run') {
      return { status: 'cells_in_use' };
    }
    throw error;
  }
}

export function endSheetRuns(
  database: Database | Transaction,
  { columnId, sheetId, workspaceId }: SheetReference & { columnId?: string },
): Promise<string[]> {
  return database.transaction(async (transaction) => {
    const unfinished = await transaction
      .select({ id: runs.id })
      .from(runs)
      .innerJoin(sheets, eq(sheets.id, runs.sheetId))
      .where(
        and(
          eq(runs.sheetId, sheetId),
          eq(sheets.workspaceId, workspaceId),
          columnId === undefined ? undefined : eq(runs.columnId, columnId),
          notInArray(runs.status, [...finishedStatuses, 'ending']),
        ),
      )
      .orderBy(runs.id);
    const ended: string[] = [];
    for (const { id: runId } of unfinished) {
      await lockRun(transaction, runId);
      const [run] = await transaction
        .select({ status: runs.status, revision: runs.revision })
        .from(runs)
        .where(eq(runs.id, runId));
      const isEnded =
        run !== undefined &&
        (await changeRunStatus(transaction, {
          workspaceId,
          runId,
          revision: run.revision,
          from: run.status,
          to: 'ending',
        }));
      if (isEnded) {
        ended.push(runId);
      }
    }
    return ended;
  });
}
