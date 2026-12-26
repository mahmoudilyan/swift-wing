import { and, asc, eq, getTableColumns, inArray } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { attempts, enrichedCells, lookups, runs, sheets } from '../schema/index.ts';

export type Attempt = typeof attempts.$inferSelect;
export type EnrichedCell = typeof enrichedCells.$inferSelect;
export type Lookup = typeof lookups.$inferSelect;

export function listEnrichedCells(
  database: Database,
  {
    workspaceId,
    sheetId,
    rowIds,
  }: { workspaceId: string; sheetId: string; rowIds: readonly string[] },
) {
  return database
    .select(getTableColumns(enrichedCells))
    .from(enrichedCells)
    .innerJoin(sheets, eq(sheets.id, enrichedCells.sheetId))
    .where(
      and(
        eq(enrichedCells.sheetId, sheetId),
        eq(sheets.workspaceId, workspaceId),
        inArray(enrichedCells.rowId, [...rowIds]),
      ),
    )
    .orderBy(asc(enrichedCells.rowId), asc(enrichedCells.columnId));
}

export function listAttempts(
  database: Database,
  { workspaceId, runId, rowId }: { workspaceId: string; runId: string; rowId: string },
) {
  return database
    .select({ attempt: getTableColumns(attempts), lookup: getTableColumns(lookups) })
    .from(attempts)
    .innerJoin(runs, eq(runs.id, attempts.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .leftJoin(lookups, and(eq(lookups.runId, attempts.runId), eq(lookups.id, attempts.lookupId)))
    .where(
      and(
        eq(attempts.runId, runId),
        eq(attempts.rowId, rowId),
        eq(sheets.workspaceId, workspaceId),
      ),
    )
    .orderBy(asc(attempts.pass), asc(attempts.position));
}
