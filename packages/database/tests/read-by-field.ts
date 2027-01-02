import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Database } from '../src/create-database.ts';
import { indexLeadChanges } from '../src/index.ts';
import { leads, sheetColumns, sheetRows } from '../src/schema/index.ts';

export async function readOrigins(database: Database, sheetId: string) {
  const columns = await database
    .select()
    .from(sheetColumns)
    .where(and(eq(sheetColumns.sheetId, sheetId), isNull(sheetColumns.deletedAt)));
  const rows = await database
    .select({ origins: sheetRows.origins })
    .from(sheetRows)
    .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)))
    .orderBy(asc(sheetRows.position));
  return rows.map(({ origins }) =>
    Object.fromEntries(
      Object.entries(origins).map(([key, origin]) => {
        const column = columns.find((one) => String(one.key) === key);
        return [column?.field ?? column?.name ?? key, origin];
      }),
    ),
  );
}

export async function readIndexOrigins(database: Database, sheetId: string) {
  const rows = await database
    .select({ origins: leads.origins })
    .from(leads)
    .innerJoin(sheetRows, eq(sheetRows.id, leads.rowId))
    .where(eq(leads.sheetId, sheetId))
    .orderBy(asc(sheetRows.position));
  return rows.map(({ origins }) => origins);
}

export async function indexAll(database: Database) {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}
