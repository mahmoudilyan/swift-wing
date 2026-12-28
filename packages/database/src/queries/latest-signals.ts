import type { LatestSignal } from '@swift-wing/shared';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { sheetRows, signalHits } from '../schema/index.ts';
import { liveRowsOf } from './lead-filters.ts';

export async function listLatestSignals(
  database: Database,
  { rowIds, sheetId }: { sheetId: string; rowIds: readonly string[] },
): Promise<Map<string, LatestSignal>> {
  const hits = await database
    .selectDistinctOn([signalHits.rowId], {
      rowId: signalHits.rowId,
      hitId: signalHits.id,
      happenedAt: signalHits.happenedAt,
      facts: signalHits.facts,
    })
    .from(signalHits)
    .where(
      and(
        eq(signalHits.sheetId, sheetId),
        inArray(signalHits.rowId, [...rowIds]),
        isNull(signalHits.wrongAt),
      ),
    )
    .orderBy(signalHits.rowId, desc(signalHits.happenedAt), desc(signalHits.id));
  return new Map(
    hits.flatMap(({ facts, happenedAt, hitId, rowId }) =>
      rowId === null ? [] : [[rowId, { hitId, facts, happenedAt: happenedAt.toISOString() }]],
    ),
  );
}

export async function countSignalLeads(database: Database, sheetId: string): Promise<number> {
  const [counted] = await database
    .select({ count: sql`count(distinct ${signalHits.rowId})`.mapWith(Number) })
    .from(signalHits)
    .innerJoin(sheetRows, eq(sheetRows.id, signalHits.rowId))
    .where(and(eq(signalHits.sheetId, sheetId), isNull(signalHits.wrongAt), liveRowsOf(sheetId)));
  return counted?.count ?? 0;
}
