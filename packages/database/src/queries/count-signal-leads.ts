import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { sheetRows, signalHits } from '../schema/index.ts';
import { liveRowsOf } from './lead-filters.ts';

export async function countSignalLeads(
  database: Pick<Database, 'select'>,
  sheetId: string,
): Promise<number> {
  const [counted] = await database
    .select({ count: sql`count(distinct ${signalHits.rowId})`.mapWith(Number) })
    .from(signalHits)
    .innerJoin(sheetRows, eq(sheetRows.id, signalHits.rowId))
    .where(and(eq(signalHits.sheetId, sheetId), isNull(signalHits.wrongAt), liveRowsOf(sheetId)));
  return counted?.count ?? 0;
}
