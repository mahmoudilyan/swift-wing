import { and, eq, notExists, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { lookups, pauseReason, runCells, runs, runStatus, sheets } from '../schema/index.ts';

export type RunStatus = (typeof runStatus.enumValues)[number];
export type PauseReason = (typeof pauseReason.enumValues)[number];

export type RunStatusChange = {
  workspaceId: string;
  runId: string;
  revision: number;
  from: RunStatus;
} & (
  | { to: Exclude<RunStatus, 'paused'> }
  | {
      to: 'paused';
      pauseReason: PauseReason;
      blockedEndpointId?: string;
      blockedPriceMicros?: number;
    }
);

type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

const allowedChanges: Record<RunStatus, readonly RunStatus[]> = {
  starting: ['running', 'ending'],
  running: ['paused', 'stopping', 'finished', 'ending'],
  stopping: ['stopped', 'ending'],
  paused: ['starting', 'ending'],
  stopped: ['starting', 'ending'],
  ending: ['ended'],
  ended: [],
  finished: [],
};

const needsClosedLookups: readonly RunStatus[] = ['finished', 'stopped', 'ended'];
const releasesCells: readonly RunStatus[] = ['finished', 'ended'];
const requeuesCells: readonly RunStatus[] = ['paused', 'stopped'];

async function isChangeable(
  transaction: Transaction,
  { workspaceId, runId, revision, from, to }: RunStatusChange,
) {
  const openLookups = transaction
    .select({ id: lookups.id })
    .from(lookups)
    .where(and(eq(lookups.runId, runs.id), eq(lookups.status, 'in_progress')));
  const [run] = await transaction
    .select({ id: runs.id })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(
      and(
        eq(runs.id, runId),
        eq(sheets.workspaceId, workspaceId),
        eq(runs.status, from),
        eq(runs.revision, revision),
        needsClosedLookups.includes(to) ? notExists(openLookups) : undefined,
      ),
    );
  return run !== undefined;
}

function pauseColumns(change: RunStatusChange) {
  if (change.to !== 'paused') {
    return { pauseReason: null, blockedEndpointId: null, blockedPriceMicros: null };
  }
  return {
    pauseReason: change.pauseReason,
    blockedEndpointId: change.blockedEndpointId ?? null,
    blockedPriceMicros: change.blockedPriceMicros ?? null,
  };
}

async function updateRun(transaction: Transaction, change: RunStatusChange) {
  await transaction
    .update(runs)
    .set({
      status: change.to,
      revision: change.revision + 1,
      ...pauseColumns(change),
      ...(releasesCells.includes(change.to) ? { finishedAt: sql`clock_timestamp()` } : {}),
    })
    .where(eq(runs.id, change.runId));
}

async function updateCells(transaction: Transaction, { runId, to }: RunStatusChange) {
  if (releasesCells.includes(to)) {
    await transaction.update(runCells).set({ heldColumnId: null }).where(eq(runCells.runId, runId));
  }
  if (requeuesCells.includes(to)) {
    await transaction
      .update(runCells)
      .set({ status: 'queued', changedAt: sql`clock_timestamp()` })
      .where(and(eq(runCells.runId, runId), eq(runCells.status, 'running')));
  }
}

export async function changeRunStatus(database: Database, change: RunStatusChange) {
  if (!allowedChanges[change.from].includes(change.to)) {
    return false;
  }
  return database.transaction(async (transaction) => {
    await transaction
      .select({ id: runs.id })
      .from(runs)
      .where(eq(runs.id, change.runId))
      .for('update');
    if (!(await isChangeable(transaction, change))) {
      return false;
    }
    await updateRun(transaction, change);
    await updateCells(transaction, change);
    return true;
  });
}
