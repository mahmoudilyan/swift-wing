import { and, asc, eq, exists, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { dataSource, lookups, runCells, runs, sheets, workspaces } from '../schema/index.ts';
import { isHeldBack, reopenRefusedLookups } from './refused-lookups.ts';
import { readRun } from './run-engine.ts';
import type { RunReference } from './run-reference.ts';
import { changeRunStatus, lockRun } from './run-status.ts';
import { servicePauses } from './service-pauses.ts';

const minuteMs = 60_000;
const firstWaitMs = 2 * minuteMs;
const longestWaitMs = 30 * minuteMs;
const triesAtOnce = 50;
const noWait = { retryAt: null, retryCount: 0 };
const refusals = ['source_unavailable', 'source_error'];
const hasAnswerSince = sql`${runs.retriedAt} < (select ${dataSource.answeredAt} from ${dataSource})`;

function isDue(at: Date) {
  return or(isNull(runs.retryAt), lte(runs.retryAt, at), hasAnswerSince);
}

function listServicePausedRuns(
  database: Pick<Database, 'select'>,
  { at, runId }: { at: Date | null; runId?: string },
) {
  return database
    .select({
      workspaceId: sheets.workspaceId,
      runId: runs.id,
      revision: runs.revision,
      retryCount: runs.retryCount,
      hasAnswerSince: sql`coalesce(${hasAnswerSince}, false)`.mapWith(Boolean),
    })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(workspaces, eq(workspaces.id, sheets.workspaceId))
    .where(
      and(
        eq(runs.status, 'paused'),
        inArray(runs.pauseReason, [...servicePauses]),
        isNull(sheets.deletedAt),
        isNull(workspaces.deletedAt),
        at === null ? undefined : isDue(at),
        runId === undefined ? undefined : eq(runs.id, runId),
      ),
    )
    .orderBy(sql`${runs.retryAt} nulls first`, asc(runs.createdAt), asc(runs.id));
}

type PausedRun = Awaited<ReturnType<typeof listServicePausedRuns>>[number];

function planNextTry({ hasAnswerSince: isOver, retryCount }: PausedRun, at: Date) {
  const failedTries = isOver ? 0 : retryCount;
  const waitMs = Math.min(longestWaitMs, firstWaitMs * 2 ** Math.min(failedTries, 10));
  return { retryAt: new Date(at.getTime() + waitMs), retryCount: failedTries + 1 };
}

function resumeRun(database: Database, { runId }: RunReference, at: Date | null) {
  return database.transaction(async (transaction): Promise<RunReference[]> => {
    await lockRun(transaction, runId);
    const [run] = await listServicePausedRuns(transaction, { at, runId });
    if (run === undefined) {
      return [];
    }
    const { revision, workspaceId } = run;
    await transaction
      .update(runs)
      .set({
        skippedEndpointIds: [],
        retriedAt: sql`clock_timestamp()`,
        ...(at === null ? noWait : planNextTry(run, at)),
      })
      .where(eq(runs.id, runId));
    await reopenRefusedLookups(transaction, runId);
    const change = { workspaceId, runId, revision, from: 'paused', to: 'starting' } as const;
    return (await changeRunStatus(transaction, change)) ? [{ workspaceId, runId }] : [];
  });
}

async function resumeRuns(
  database: Database,
  paused: readonly RunReference[],
  at: Date | null,
): Promise<RunReference[]> {
  const resumed: RunReference[] = [];
  for (const reference of paused) {
    resumed.push(...(await resumeRun(database, reference, at)));
  }
  return resumed;
}

export async function resumeServicePausedRuns(database: Database): Promise<RunReference[]> {
  return resumeRuns(database, await listServicePausedRuns(database, { at: null }), null);
}

export async function retryServicePausedRuns(
  database: Database,
  { at }: { at: Date },
): Promise<RunReference[]> {
  return resumeRuns(database, await listServicePausedRuns(database, { at }).limit(triesAtOnce), at);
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
    await transaction
      .update(runs)
      .set({ retriedAt: null, ...noWait })
      .where(eq(runs.id, runId));
    await transaction.update(dataSource).set({ answeredAt: sql`clock_timestamp()` });
  }
  return !run.hasAnswer;
}

export async function isRunWaitingForAnswer(
  database: Database,
  reference: RunReference,
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    await lockRun(transaction, reference.runId);
    return (
      (await readRun(transaction, reference)) !== undefined &&
      (await isWaitingForAnswer(transaction, reference.runId))
    );
  });
}

export async function holdBackRow(
  database: Database,
  { rowId, ...reference }: RunReference & { rowId: string },
): Promise<boolean> {
  const { runId } = reference;
  return database.transaction(async (transaction) => {
    await lockRun(transaction, runId);
    if (
      (await readRun(transaction, reference)) === undefined ||
      !(await isWaitingForAnswer(transaction, runId))
    ) {
      return false;
    }
    const { rowCount } = await transaction
      .update(runCells)
      .set({ status: 'queued', changedAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(runCells.runId, runId),
          eq(runCells.rowId, rowId),
          eq(runCells.status, 'running'),
          isHeldBack(transaction),
        ),
      );
    return rowCount === 1;
  });
}
