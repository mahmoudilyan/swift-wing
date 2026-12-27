import type { RunRecord } from '@swift-wing/shared';
import { and, count, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { runCells, runs, sheets, waterfallVersions } from '../schema/index.ts';
import type { SheetReference } from './lead-filters.ts';
import type { RunReference } from './run-reference.ts';
import { finishedStatuses } from './run-status.ts';
import type { CellStatus } from './runs.ts';

type SelectDatabase = Pick<Database, 'select' | 'selectDistinctOn'>;
type StoredRun = Awaited<ReturnType<typeof selectRuns>>[number];

const finalStatuses: readonly CellStatus[] = ['found', 'not_found', 'error', 'skipped'];

function selectRuns(database: SelectDatabase, filter: SQL | undefined) {
  return database
    .select({
      id: runs.id,
      sheetId: runs.sheetId,
      sheetName: sheets.name,
      revision: runs.revision,
      columnId: runs.columnId,
      columnName: runs.columnName,
      output: waterfallVersions.output,
      status: runs.status,
      pauseReason: runs.pauseReason,
      spentMicros: runs.spentMicros,
      limitMicros: runs.spendingLimitMicros,
      createdAt: runs.createdAt,
      finishedAt: runs.finishedAt,
    })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .where(and(eq(runs.kind, 'full'), isNull(sheets.deletedAt), filter))
    .orderBy(desc(runs.createdAt), desc(runs.id))
    .$dynamic();
}

async function countRunCells(database: SelectDatabase, runIds: readonly string[]) {
  if (runIds.length === 0) {
    return new Map<string, Partial<Record<CellStatus, number>>>();
  }
  const totals = await database
    .select({ runId: runCells.runId, status: runCells.status, total: count() })
    .from(runCells)
    .where(inArray(runCells.runId, [...runIds]))
    .groupBy(runCells.runId, runCells.status);
  return new Map(
    [...Map.groupBy(totals, ({ runId }) => runId)].map(([runId, counts]) => [
      runId,
      Object.fromEntries(counts.map(({ status, total }) => [status, total])),
    ]),
  );
}

function summarize(run: StoredRun, counts: Partial<Record<CellStatus, number>>): RunRecord {
  const total = (statuses: readonly CellStatus[]) =>
    statuses.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
  const doneCount = total(finalStatuses);
  return {
    ...run,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    doneCount,
    leadCount: doneCount + total(['queued', 'running']),
    found: total(['found']),
    noMatch: total(['not_found']),
    failed: total(['error']),
    skipped: total(['skipped']),
  };
}

async function summarizeAll(database: SelectDatabase, stored: readonly StoredRun[]) {
  const counts = await countRunCells(
    database,
    stored.map(({ id }) => id),
  );
  return stored.map((run) => summarize(run, counts.get(run.id) ?? {}));
}

export async function listRunBarRuns(
  database: SelectDatabase,
  { sheetId, workspaceId }: SheetReference,
): Promise<RunRecord[]> {
  const ofSheet = and(eq(runs.sheetId, sheetId), eq(sheets.workspaceId, workspaceId));
  const unfinished = await selectRuns(
    database,
    and(ofSheet, notInArray(runs.status, [...finishedStatuses])),
  );
  const first =
    unfinished.length > 0
      ? unfinished
      : await selectRuns(database, ofSheet).orderBy(desc(runs.finishedAt)).limit(1);
  const [earliest] = first.map(({ createdAt }) => createdAt).sort((a, b) => Number(a) - Number(b));
  if (earliest === undefined) {
    return [];
  }
  const shown = await selectRuns(
    database,
    and(
      ofSheet,
      sql`(${runs.finishedAt} is null or ${runs.finishedAt} > ${earliest.toISOString()}::timestamptz)`,
    ),
  );
  return summarizeAll(database, shown);
}

export async function countRunLeads(database: SelectDatabase, runIds: readonly string[]) {
  const leads = database
    .select({
      isDone: sql`bool_and(${runCells.status}::text = any(${sql.param(finalStatuses)}::text[]))`
        .mapWith(Boolean)
        .as('is_done'),
    })
    .from(runCells)
    .where(sql`${runCells.runId} = any(${sql.param(runIds)}::uuid[])`)
    .groupBy(runCells.rowId)
    .as('run_leads');
  const [total] = await database
    .select({
      leadCount: count(),
      doneCount: sql`count(*) filter (where ${leads.isDone})`.mapWith(Number),
    })
    .from(leads);
  return total ?? { leadCount: 0, doneCount: 0 };
}

export async function listNewestColumnRuns(
  database: SelectDatabase,
  { sheetId, workspaceId }: SheetReference,
): Promise<RunRecord[]> {
  const newest = database
    .selectDistinctOn([runs.columnId], { id: runs.id })
    .from(runs)
    .where(and(eq(runs.sheetId, sheetId), eq(runs.kind, 'full')))
    .orderBy(runs.columnId, desc(runs.createdAt), desc(runs.id));
  return summarizeAll(
    database,
    await selectRuns(database, and(eq(sheets.workspaceId, workspaceId), inArray(runs.id, newest))),
  );
}

export async function findRunSummary(
  database: SelectDatabase,
  { runId, workspaceId }: RunReference,
): Promise<RunRecord | undefined> {
  const stored = await selectRuns(
    database,
    and(eq(runs.id, runId), eq(sheets.workspaceId, workspaceId)),
  );
  const [summary] = await summarizeAll(database, stored);
  return summary;
}

export async function listRuns(
  database: SelectDatabase,
  { page, pageSize, workspaceId }: { workspaceId: string; page: number; pageSize: number },
): Promise<{ runs: RunRecord[]; runCount: number }> {
  const [stored, [total]] = await Promise.all([
    selectRuns(database, eq(sheets.workspaceId, workspaceId))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    database
      .select({ runCount: count() })
      .from(runs)
      .innerJoin(sheets, eq(sheets.id, runs.sheetId))
      .where(
        and(eq(sheets.workspaceId, workspaceId), eq(runs.kind, 'full'), isNull(sheets.deletedAt)),
      ),
  ]);
  return { runs: await summarizeAll(database, stored), runCount: total?.runCount ?? 0 };
}
