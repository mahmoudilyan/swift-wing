import { and, asc, count, eq, getTableColumns } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  cellStatus,
  runCells,
  runPrices,
  runs,
  sheets,
  waterfallInputs,
  waterfallSteps,
  waterfallVersions,
} from '../schema/index.ts';

export type CellStatus = (typeof cellStatus.enumValues)[number];
export type Run = typeof runs.$inferSelect;
export type RunCell = typeof runCells.$inferSelect;
export type RunPrice = typeof runPrices.$inferSelect;
export type WaterfallInput = typeof waterfallInputs.$inferSelect;
export type WaterfallStep = typeof waterfallSteps.$inferSelect;
export type WaterfallVersion = typeof waterfallVersions.$inferSelect;

type RunRequest = { workspaceId: string; runId: string };

export async function findWaterfall(
  database: Database,
  { workspaceId, versionId }: { workspaceId: string; versionId: string },
) {
  const owned = and(eq(waterfallVersions.id, versionId), eq(sheets.workspaceId, workspaceId));
  const [version] = await database
    .select(getTableColumns(waterfallVersions))
    .from(waterfallVersions)
    .innerJoin(sheets, eq(sheets.id, waterfallVersions.sheetId))
    .where(owned);
  if (version === undefined) {
    return undefined;
  }
  const [inputs, steps] = await Promise.all([
    database
      .select(getTableColumns(waterfallInputs))
      .from(waterfallInputs)
      .innerJoin(waterfallVersions, eq(waterfallVersions.id, waterfallInputs.versionId))
      .innerJoin(sheets, eq(sheets.id, waterfallVersions.sheetId))
      .where(owned)
      .orderBy(asc(waterfallInputs.name)),
    database
      .select(getTableColumns(waterfallSteps))
      .from(waterfallSteps)
      .innerJoin(waterfallVersions, eq(waterfallVersions.id, waterfallSteps.versionId))
      .innerJoin(sheets, eq(sheets.id, waterfallVersions.sheetId))
      .where(owned)
      .orderBy(asc(waterfallSteps.position)),
  ]);
  return { version, inputs, steps };
}

function ownedRun({ workspaceId, runId }: RunRequest) {
  return and(eq(runs.id, runId), eq(sheets.workspaceId, workspaceId));
}

async function countCells(database: Database, request: RunRequest) {
  const totals = await database
    .select({ status: runCells.status, total: count() })
    .from(runCells)
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(ownedRun(request))
    .groupBy(runCells.status);
  const counts: Record<CellStatus, number> = {
    queued: 0,
    running: 0,
    found: 0,
    not_found: 0,
    error: 0,
    skipped: 0,
  };
  for (const { status, total } of totals) {
    counts[status] = total;
  }
  return counts;
}

export async function findRun(database: Database, request: RunRequest) {
  const [run] = await database
    .select(getTableColumns(runs))
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(ownedRun(request));
  if (run === undefined) {
    return undefined;
  }
  const [prices, counts] = await Promise.all([
    database
      .select(getTableColumns(runPrices))
      .from(runPrices)
      .innerJoin(runs, eq(runs.id, runPrices.runId))
      .innerJoin(sheets, eq(sheets.id, runs.sheetId))
      .where(ownedRun(request))
      .orderBy(asc(runPrices.endpointId)),
    countCells(database, request),
  ]);
  return { run, prices, counts };
}

export function listRunCells(database: Database, request: RunRequest) {
  return database
    .select(getTableColumns(runCells))
    .from(runCells)
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(ownedRun(request))
    .orderBy(asc(runCells.ordinal), asc(runCells.rowId));
}
