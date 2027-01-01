import { leadKeys, unknownOrigin } from '@swift-wing/shared';
import type { LeadKey } from '@swift-wing/shared';
import { and, eq, gte, isNull, max, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { enrichedCells, sheetColumns, sheetRows } from '../schema/index.ts';
import { splitIntoBatches } from './id-lists.ts';
import { readFieldKeys } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';
import { readLeadValues } from './read-lead-values.ts';

const batchSize = 5000;

export type RowOrigins = readonly (string | null)[];

export async function listRowKeys(
  transaction: Transaction,
  sheetId: string,
  columns: readonly ListColumn[],
): Promise<LeadKey[][]> {
  const fieldKeys = readFieldKeys(columns);
  const rows = await transaction
    .select({ values: sheetRows.values })
    .from(sheetRows)
    .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)));
  return rows.map(({ values }) => leadKeys(readLeadValues(values, fieldKeys)));
}

export function countRows(transaction: Pick<Database, '$count'>, sheetId: string) {
  return transaction.$count(
    sheetRows,
    and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)),
  );
}

function toStoredValues(columns: readonly ListColumn[], cells: readonly string[]) {
  return Object.fromEntries(
    columns.flatMap(({ key }, index) => {
      const value = cells[index] ?? '';
      return value === '' ? [] : [[String(key), value]];
    }),
  );
}

function toStoredOrigins(
  columns: readonly ListColumn[],
  cells: readonly string[],
  origins: RowOrigins,
) {
  return Object.fromEntries(
    columns.flatMap(({ key }, index) => {
      const origin = origins[index] ?? null;
      return origin === null || (cells[index] ?? '') === '' ? [] : [[String(key), origin]];
    }),
  );
}

async function markTypedValues(transaction: Transaction, sheetId: string, firstPosition: number) {
  await transaction.insert(enrichedCells).select(
    transaction
      .select({
        sheetId: sheetRows.sheetId,
        rowId: sheetRows.id,
        columnId: sheetColumns.id,
        status: sql`null::cell_status`.as('status'),
        runId: sql`null::uuid`.as('run_id'),
        valueRunId: sql`null::uuid`.as('value_run_id'),
        valueEndpointId: sql`null::text`.as('value_endpoint_id'),
        editedAt: sql`now()`.as('edited_at'),
        updatedAt: sql`now()`.as('updated_at'),
      })
      .from(sheetRows)
      .innerJoin(
        sheetColumns,
        and(
          eq(sheetColumns.sheetId, sheetRows.sheetId),
          eq(sheetColumns.kind, 'waterfall'),
          isNull(sheetColumns.deletedAt),
        ),
      )
      .where(
        and(
          eq(sheetRows.sheetId, sheetId),
          gte(sheetRows.position, firstPosition),
          sql`${sheetRows.values} ? ${sheetColumns.key}::text`,
        ),
      ),
  );
}

export async function appendRows(
  transaction: Transaction,
  sheetId: string,
  {
    columns,
    rows,
    origins,
    hasFoundContacts = false,
  }: {
    columns: readonly ListColumn[];
    rows: readonly (readonly string[])[];
    origins: readonly RowOrigins[] | 'own';
    hasFoundContacts?: boolean;
  },
): Promise<string[]> {
  const [last] = await transaction
    .select({ position: max(sheetRows.position) })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId));
  const firstPosition = (last?.position ?? 0) + 1;
  const rowIds: string[] = [];
  for (const { start, items } of splitIntoBatches(rows, batchSize)) {
    const added = await transaction
      .insert(sheetRows)
      .values(
        items.map((cells, index) => ({
          sheetId,
          position: firstPosition + start + index,
          values: toStoredValues(columns, cells),
          origins:
            origins === 'own'
              ? {}
              : toStoredOrigins(
                  columns,
                  cells,
                  origins[start + index] ?? columns.map(() => unknownOrigin),
                ),
          hasFoundContacts,
        })),
      )
      .returning({ id: sheetRows.id });
    for (const { id } of added) {
      rowIds.push(id);
    }
  }
  if (rowIds.length > 0 && columns.some(({ kind }) => kind === 'waterfall')) {
    await markTypedValues(transaction, sheetId, firstPosition);
  }
  return rowIds;
}
