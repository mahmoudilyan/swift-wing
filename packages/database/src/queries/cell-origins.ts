import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheetRows } from '../schema/index.ts';
import { isSameContact } from './contact-hash.ts';
import { findContactKind, findFoundContacts, wasFoundBefore } from './found-contacts.ts';
import { listColumns } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';

type TypedCell = {
  workspaceId: string;
  sheetId: string;
  column: Pick<ListColumn, 'field' | 'key'>;
  values: Readonly<Record<string, string>>;
  origins: Readonly<Record<string, string>>;
  phoneAddedAt: number;
  value: string | null;
};

export type TypedOrigins = { origins: SQL; isNewPhone?: boolean };

const keyName = (key: number) => sql`${String(key)}::text`;

function foldCell(text: SQL) {
  return sql`lower(regexp_replace(${text}, '[\\s\\u00a0\\u2007\\u202f\\ufeff]+', '', 'g'))`;
}

export function withOrigin(key: number, source: string) {
  return sql`${sheetRows.origins} || jsonb_build_object(${keyName(key)}, ${source}::text)`;
}

function withoutOrigin(key: number) {
  return sql`${sheetRows.origins} - ${keyName(key)}`;
}

function keepForSameText(key: number, value: string | null) {
  const stored = sql`${sheetRows.values} ->> ${keyName(key)}`;
  return sql`case when ${foldCell(stored)} = ${foldCell(sql`${value}::text`)}
    then ${sheetRows.origins} else ${withoutOrigin(key)} end`;
}

async function readField(
  transaction: Transaction,
  { sheetId, values }: TypedCell,
  field: 'country' | 'phone',
) {
  const columns = await listColumns(transaction, sheetId);
  const key = columns.find((column) => column.field === field)?.key;
  const value = key === undefined ? undefined : values[key];
  return key === undefined || value === undefined ? undefined : { key, value };
}

async function addPhoneOrigin(transaction: Transaction, cell: TypedCell, kept: SQL) {
  const phone = await readField(transaction, cell, 'phone');
  if (phone === undefined || cell.origins[phone.key] !== undefined) {
    return kept;
  }
  const contact = { kind: 'phone' as const, value: phone.value, country: cell.value };
  const [known] = await findFoundContacts(transaction, cell.workspaceId, [contact]);
  return known !== undefined && wasFoundBefore(known, cell.phoneAddedAt)
    ? sql`(${kept}) || jsonb_build_object(${keyName(phone.key)}, ${known.source}::text)`
    : kept;
}

export async function chooseTypedOrigins(
  transaction: Transaction,
  cell: TypedCell,
): Promise<TypedOrigins> {
  const { workspaceId, column, values, value } = cell;
  const { field, key } = column;
  const kind = findContactKind(field);
  if (kind === undefined) {
    const kept = keepForSameText(key, value);
    return {
      origins: field === 'country' ? await addPhoneOrigin(transaction, cell, kept) : kept,
    };
  }
  const country =
    kind === 'phone' ? (await readField(transaction, cell, 'country'))?.value : undefined;
  const typed = { kind, value: value ?? '', country: country ?? null };
  if (isSameContact({ ...typed, value: values[key] ?? '' }, typed)) {
    return { origins: sql`${sheetRows.origins}` };
  }
  const [known] = await findFoundContacts(transaction, workspaceId, [typed]);
  return {
    origins: known === undefined ? withoutOrigin(key) : withOrigin(key, known.source),
    isNewPhone: field === 'phone',
  };
}
