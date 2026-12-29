import { and, asc, eq, exists, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { dataSource, lookups, runs, sheets, workspaces } from '../schema/index.ts';
import { readRun } from './run-engine.ts';
import type { RunReference } from './run-reference.ts';
import { changeRunStatus, lockRun } from './run-status.ts';
import { isServicePause, servicePauses } from './service-pauses.ts';

type Wait = { retryAt: Date | null; retryCount: number };

const minuteMs = 60_000;
const firstWaitMs = 2 * minuteMs;
const longestWaitMs = 30 * minuteMs;
const runsAtOnce = 50;
const noWait: Wait = { retryAt: null, retryCount: 0 };
const refusals = ['source_unavailable', 'source_error'];

function listServicePausedRuns(database: Pick<Database, 'select'>) {
  return database
    .select({ workspaceId: sheets.workspaceId, runId: runs.id })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(workspaces, eq(workspaces.id, sheets.workspaceId))
    .where(
      and(
        eq(runs.status, 'paused'),
        inArray(runs.pauseReason, [...servicePauses]),
        isNull(sheets.deletedAt),
        isNull(workspaces.deletedAt),
      ),
    )
    .orderBy(sql`${runs.retriedAt} nulls first`, asc(runs.createdAt), asc(runs.id));
}

function resumeRun(database: Database, reference: RunReference, retriedAt: SQL | null) {
  return database.transaction(async (transaction) => {
    await lockRun(transaction, reference.runId);
    const run = await readRun(transaction, reference);
    if (run?.status !== 'paused' || !isServicePause(run.pauseReason)) {
      return false;
    }
    await transaction
      .update(runs)
      .set({ skippedEndpointIds: [], retriedAt })
      .where(eq(runs.id, reference.runId));
    return changeRunStatus(transaction, {
      ...reference,
      revision: run.revision,
      from: 'paused',
      to: 'starting',
    });
  });
}

async function resumeRuns(
  database: Database,
  paused: readonly RunReference[],
  retriedAt: SQL | null,
) {
  const resumed: RunReference[] = [];
  for (const reference of paused) {
    if (await resumeRun(database, reference, retriedAt)) {
      resumed.push(reference);
    }
  }
  return resumed;
}

async function forgetWait(database: Pick<Database, 'update'>) {
  await database.update(dataSource).set(noWait).where(gt(dataSource.retryCount, 0));
}

export async function resumeServicePausedRuns(database: Database): Promise<RunReference[]> {
  await forgetWait(database);
  return resumeRuns(database, await listServicePausedRuns(database), null);
}

function countRunsToTry(database: Database, at: Date): Promise<number> {
  return database.transaction(async (transaction) => {
    const [wait] = await transaction
      .select({ retryAt: dataSource.retryAt, retryCount: dataSource.retryCount })
      .from(dataSource)
      .for('update');
    if (wait === undefined || (wait.retryAt !== null && wait.retryAt > at)) {
      return 0;
    }
    const { retryCount } = wait;
    const waitMs = Math.min(longestWaitMs, firstWaitMs * 2 ** Math.min(retryCount, 10));
    await transaction
      .update(dataSource)
      .set({ retryAt: new Date(at.getTime() + waitMs), retryCount: retryCount + 1 });
    return retryCount === 0 ? runsAtOnce : 1;
  });
}

async function hasOpenTry(database: Database) {
  const [open] = await database
    .select({ id: runs.id })
    .from(runs)
    .where(and(inArray(runs.status, ['starting', 'running']), isNotNull(runs.retriedAt)))
    .limit(1);
  return open !== undefined;
}

export async function retryServicePausedRuns(
  database: Database,
  { at }: { at: Date },
): Promise<RunReference[]> {
  const paused = await listServicePausedRuns(database).limit(runsAtOnce);
  if (paused.length > 0) {
    const count = await countRunsToTry(database, at);
    return resumeRuns(database, paused.slice(0, count), sql`clock_timestamp()`);
  }
  if (!(await hasOpenTry(database))) {
    await forgetWait(database);
  }
  return [];
}

export async function isWaitingForAnswer(
  transaction: Transaction,
  runId: string,
): Promise<boolean> {
  const answers = transaction
    .select({ id: lookups.id })
    .from(lookups)
    .where(
      and(
        eq(lookups.runId, runs.id),
        gt(lookups.finishedAt, runs.retriedAt),
        inArray(lookups.status, ['found', 'not_found', 'failed']),
        sql`coalesce(${lookups.failureReason}, '') <> all(${sql.param(refusals)}::text[])`,
      ),
    );
  const [run] = await transaction
    .select({ retriedAt: runs.retriedAt, hasAnswer: exists(answers).mapWith(Boolean) })
    .from(runs)
    .where(eq(runs.id, runId));
  if (run === undefined || run.retriedAt === null) {
    return false;
  }
  if (run.hasAnswer) {
    await transaction.update(runs).set({ retriedAt: null }).where(eq(runs.id, runId));
    await forgetWait(transaction);
  }
  return !run.hasAnswer;
}
