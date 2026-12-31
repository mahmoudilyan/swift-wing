import { isStoreField, leadFieldLabels, readLeadField } from '@swift-wing/shared';
import type { ColumnField, LeadField } from '@swift-wing/shared';
import { and, asc, eq, isNull, max, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { sheetColumns, sheets } from '../schema/index.ts';

export type NewColumn = { name: string; field: ColumnField | null };
export type ListColumn = Awaited<ReturnType<typeof listColumns>>[number];
export type FieldKeys = ReadonlyMap<LeadField, number>;

export function listColumns(database: Pick<Database, 'select'>, sheetId: string) {
  return database
    .select({
      id: sheetColumns.id,
      key: sheetColumns.key,
      kind: sheetColumns.kind,
      name: sheetColumns.name,
      field: sheetColumns.field,
    })
    .from(sheetColumns)
    .where(and(eq(sheetColumns.sheetId, sheetId), isNull(sheetColumns.deletedAt)))
    .orderBy(asc(sheetColumns.position));
}

export function readFieldKeys(columns: readonly Pick<ListColumn, 'field' | 'key'>[]): FieldKeys {
  return new Map(
    columns.flatMap(({ field, key }) => {
      const leadField = readLeadField(field);
      return leadField === null ? [] : [[leadField, key]];
    }),
  );
}

async function takeKeys(transaction: Transaction, sheetId: string, total: number) {
  const [sheet] = await transaction
    .update(sheets)
    .set({ nextColumnKey: sql`${sheets.nextColumnKey} + ${total}` })
    .where(eq(sheets.id, sheetId))
    .returning({ nextKey: sheets.nextColumnKey });
  if (sheet === undefined) {
    throw new Error('The list does not exist');
  }
  return sheet.nextKey - total;
}

export async function addColumns(
  transaction: Transaction,
  sheetId: string,
  columns: readonly NewColumn[],
): Promise<ListColumn[]> {
  if (columns.length === 0) {
    return [];
  }
  const firstKey = await takeKeys(transaction, sheetId, columns.length);
  const [last] = await transaction
    .select({ position: max(sheetColumns.position) })
    .from(sheetColumns)
    .where(eq(sheetColumns.sheetId, sheetId));
  const firstPosition = (last?.position ?? 0) + 1;
  const added = await transaction
    .insert(sheetColumns)
    .values(
      columns.map((column, index) => ({
        ...column,
        sheetId,
        kind: 'text' as const,
        key: firstKey + index,
        position: firstPosition + index,
      })),
    )
    .returning({
      id: sheetColumns.id,
      key: sheetColumns.key,
      kind: sheetColumns.kind,
      name: sheetColumns.name,
      field: sheetColumns.field,
    });
  return added.toSorted((left, right) => left.key - right.key);
}

function chooseFreeName(name: string, taken: ReadonlySet<string>) {
  let candidate = name;
  for (let number = 2; taken.has(candidate.toLowerCase()); number += 1) {
    candidate = `${name} ${number}`;
  }
  return candidate;
}

export function describeFieldColumns(
  fields: readonly LeadField[],
  existing: readonly Pick<ListColumn, 'field' | 'name'>[] = [],
): NewColumn[] {
  const taken = new Set(existing.map(({ name }) => name.trim().toLowerCase()));
  return fields
    .filter((field) => existing.every((column) => column.field !== field))
    .map((field) => ({ field, name: chooseFreeName(leadFieldLabels[field], taken) }));
}

export async function ensureFieldColumns(
  transaction: Transaction,
  sheetId: string,
  fields: readonly LeadField[],
): Promise<ListColumn[]> {
  const existing = await listColumns(transaction, sheetId);
  const added = await addColumns(transaction, sheetId, describeFieldColumns(fields, existing));
  return [...existing, ...added];
}

export async function ensureTextColumns(
  transaction: Transaction,
  sheetId: string,
  names: readonly string[],
): Promise<void> {
  const existing = await listColumns(transaction, sheetId);
  const isMissing = (name: string) => findTextColumn(existing, name) === undefined;
  await addColumns(
    transaction,
    sheetId,
    names.filter(isMissing).map((name) => ({ name, field: null })),
  );
}

export function findTextColumn<Column extends Pick<ListColumn, 'field' | 'kind' | 'name'>>(
  columns: readonly Column[],
  name: string,
) {
  return columns.find(
    (column) =>
      (isStoreField(column.field) || (column.field === null && column.kind === 'text')) &&
      column.name.trim().toLowerCase() === name.toLowerCase(),
  );
}
