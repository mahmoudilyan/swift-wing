import { blankMarkers } from '@swift-wing/shared';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheetColumns, sheetRows, sheetStats, sheets } from '../schema/index.ts';

export async function refreshSheetStats(
  transaction: Transaction,
  { sheetId, changedAt }: { sheetId: string; changedAt?: Date },
) {
  const isFilled = sql`${sheetColumns.key} is not null
    and lower(btrim(coalesce(${sheetRows.values} ->> ${sheetColumns.key}::text, '')))
      <> all(${sql.param([...blankMarkers])}::text[])`;
  const changed = sql`${changedAt?.toISOString() ?? sql`clock_timestamp()`}::timestamptz`;
  await transaction
    .insert(sheetStats)
    .select(
      transaction
        .select({
          sheetId: sheets.id,
          leadCount: count(sheetRows.id).as('lead_count'),
          emailCount:
            sql`case when ${sheetColumns.key} is not null then count(${sheetRows.id}) filter (where ${isFilled}) end`.as(
              'email_count',
            ),
          changedAt: changed.as('changed_at'),
          syncedAt: sql`case when ${sheets.isLive} then clock_timestamp() end`.as('synced_at'),
        })
        .from(sheets)
        .leftJoin(
          sheetColumns,
          and(
            eq(sheetColumns.sheetId, sheets.id),
            eq(sheetColumns.field, 'work_email'),
            isNull(sheetColumns.deletedAt),
          ),
        )
        .leftJoin(sheetRows, and(eq(sheetRows.sheetId, sheets.id), isNull(sheetRows.deletedAt)))
        .where(eq(sheets.id, sheetId))
        .groupBy(sheets.id, sheetColumns.key),
    )
    .onConflictDoUpdate({
      target: sheetStats.sheetId,
      set: {
        leadCount: sql`excluded.lead_count`,
        emailCount: sql`excluded.email_count`,
        changedAt: sql`greatest(${sheetStats.changedAt}, excluded.changed_at)`,
      },
    });
}
