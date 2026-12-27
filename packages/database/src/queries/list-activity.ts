import { and, count, desc, eq, sql, sum } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { listBuilds, runCells, runs } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { finishedStatuses } from './run-status.ts';

type Reader = Pick<Database, 'select' | 'selectDistinctOn'>;

export async function findRunTotals(database: Reader, sheetIds: readonly string[]) {
  const hasFull = (statuses: string) =>
    sql`coalesce(bool_or(${runs.status} in ${sql.raw(statuses)}) filter (where ${runs.kind} = 'full'), false)`.mapWith(
      Boolean,
    );
  const found = await database
    .select({
      sheetId: runs.sheetId,
      spentMicros: sum(runs.spentMicros).mapWith(Number),
      isRunning: hasFull(`('starting', 'running')`),
      isPaused: hasFull(`('paused', 'stopping', 'stopped')`),
    })
    .from(runs)
    .where(isOneOf(runs.sheetId, sheetIds))
    .groupBy(runs.sheetId);
  return new Map(found.map(({ sheetId, ...totals }) => [sheetId, totals]));
}

export async function findNewestRuns(database: Reader, sheetIds: readonly string[]) {
  const found = await database
    .selectDistinctOn([runs.sheetId], { sheetId: runs.sheetId, status: runs.status })
    .from(runs)
    .where(and(isOneOf(runs.sheetId, sheetIds), eq(runs.kind, 'full')))
    .orderBy(runs.sheetId, desc(runs.createdAt), desc(runs.id));
  return new Map(found.map(({ sheetId, status }) => [sheetId, status]));
}

export async function findNewestBuilds(database: Reader, sheetIds: readonly string[]) {
  const found = await database
    .selectDistinctOn([listBuilds.sheetId], {
      sheetId: listBuilds.sheetId,
      status: listBuilds.status,
      done: listBuilds.addedCount,
      total: listBuilds.requestedCount,
      spentMicros:
        sql`sum(${listBuilds.spentMicros}) over (partition by ${listBuilds.sheetId})`.mapWith(
          Number,
        ),
    })
    .from(listBuilds)
    .where(isOneOf(listBuilds.sheetId, sheetIds))
    .orderBy(listBuilds.sheetId, desc(listBuilds.createdAt), desc(listBuilds.id));
  return new Map(found.map(({ sheetId, ...build }) => [sheetId, build]));
}

type FullRun = {
  id: string;
  sheetId: string;
  status: (typeof runs.$inferSelect)['status'];
  createdAt: Date;
  finishedAt: Date | null;
};

function chooseShownRuns(fullRuns: readonly FullRun[]) {
  const unfinished = fullRuns.filter(({ status }) => !finishedStatuses.includes(status));
  const readEnd = ({ finishedAt }: FullRun) => finishedAt?.getTime() ?? 0;
  const [last] = fullRuns.toSorted((left, right) => readEnd(right) - readEnd(left));
  const chosen = unfinished.length > 0 || last === undefined ? unfinished : [last];
  const start = Math.min(...chosen.map(({ createdAt }) => createdAt.getTime()));
  return fullRuns.filter((run) => chosen.includes(run) || readEnd(run) > start);
}

export async function findRunProgress(database: Reader, sheetIds: readonly string[]) {
  const fullRuns = await database
    .select({
      id: runs.id,
      sheetId: runs.sheetId,
      status: runs.status,
      createdAt: runs.createdAt,
      finishedAt: runs.finishedAt,
    })
    .from(runs)
    .where(and(isOneOf(runs.sheetId, sheetIds), eq(runs.kind, 'full')));
  const shownRunIds = sheetIds.flatMap((sheetId) =>
    chooseShownRuns(fullRuns.filter((run) => run.sheetId === sheetId)).map(({ id }) => id),
  );
  const leads = database
    .select({
      sheetId: runCells.sheetId,
      isDone: sql`bool_and(${runCells.status} not in ('queued', 'running'))`.as('is_done'),
    })
    .from(runCells)
    .where(isOneOf(runCells.runId, shownRunIds))
    .groupBy(runCells.sheetId, runCells.rowId)
    .as('leads');
  const found = await database
    .select({
      sheetId: leads.sheetId,
      total: count(),
      done: sql`count(*) filter (where ${leads.isDone})`.mapWith(Number),
    })
    .from(leads)
    .groupBy(leads.sheetId);
  return new Map(found.map(({ sheetId, ...progress }) => [sheetId, progress]));
}
