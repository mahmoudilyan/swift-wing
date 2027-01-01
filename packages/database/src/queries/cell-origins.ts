import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { sheetRows } from '../schema/index.ts';
import { isSameContact } from './contact-hash.ts';
import { findContactKind, findFoundContacts } from './found-contacts.ts';
import { listColumns } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';

type TypedCell = {
  workspaceId: string;
  sheetId: string;
  column: Pick<ListColumn, 'field' | 'key'>;
  values: Readonly<Record<string, string>>;
  value: string | null;
};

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

async function readCountry(transaction: Transaction, { sheetId, values }: TypedCell) {
  const columns = await listColumns(transaction, sheetId);
  const key = columns.find(({ field }) => field === 'country')?.key;
  return key === undefined ? null : (values[key] ?? null);
}

export async function chooseTypedOrigins(transaction: Transaction, cell: TypedCell): Promise<SQL> {
  const { workspaceId, column, values, value } = cell;
  const { field, key } = column;
  const kind = findContactKind(field);
  if (kind === undefined) {
    return keepForSameText(key, value);
  }
  const country = kind === 'phone' ? await readCountry(transaction, cell) : null;
  const typed = { kind, value: value ?? '', country };
  if (isSameContact({ kind, value: values[key] ?? '', country }, typed)) {
    return sql`${sheetRows.origins}`;
  }
  const [known] = await findFoundContacts(transaction, workspaceId, [typed]);
  return known === undefined ? withoutOrigin(key) : withOrigin(key, known.source);
}
