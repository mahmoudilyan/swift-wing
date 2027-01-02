import type { ColumnField } from '@swift-wing/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { SQLWrapper } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { foundContacts, leads, sheetColumns, sheetRows, sheets } from '../schema/index.ts';
import type { RowOrigins } from './append-rows.ts';
import { hashContact, hashSpellings } from './contact-hash.ts';
import type { Contact, FoundContactKind } from './contact-hash.ts';
import { splitIntoBatches } from './id-lists.ts';
import type { ListColumn } from './list-columns.ts';

export type FoundContact = Contact & { source: string; foundAt?: Date | null | undefined };
export type KnownContact = { source: string; foundAt: Date | null };

const batchSize = 5000;

export const phoneAddedAt = sql`floor(extract(epoch from
  greatest(uuid_extract_timestamp(${sheetRows.leadId}), ${sheetRows.phoneTypedAt})
) * 1000)`.mapWith(Number);

const contactKinds: Partial<Record<ColumnField, FoundContactKind>> = {
  name: 'name',
  founder_name: 'name',
  work_email: 'email',
  personal_email: 'email',
  phone: 'phone',
  whatsapp: 'phone',
};

export function findContactKind(field: ColumnField | null): FoundContactKind | undefined {
  return field === null ? undefined : contactKinds[field];
}

export async function markFoundContacts(
  transaction: Transaction,
  workspaceId: string,
  contacts: readonly FoundContact[],
): Promise<void> {
  const records = new Map<string, typeof foundContacts.$inferInsert>();
  for (const { foundAt, source, ...contact } of contacts) {
    const [valueHash] = hashSpellings(workspaceId, contact);
    if (valueHash !== undefined && !records.has(valueHash)) {
      const when = foundAt === undefined ? {} : { foundAt };
      records.set(valueHash, { workspaceId, kind: contact.kind, valueHash, source, ...when });
    }
  }
  const sorted = [...records].toSorted(([left], [right]) => (left < right ? -1 : 1));
  for (const { items } of splitIntoBatches(sorted, batchSize)) {
    await transaction
      .insert(foundContacts)
      .values(items.map(([, record]) => record))
      .onConflictDoUpdate({
        target: [foundContacts.workspaceId, foundContacts.kind, foundContacts.valueHash],
        set: { source: sql`${foundContacts.source}` },
      });
  }
}

export function wasFoundBefore({ foundAt }: KnownContact, phoneAddedAt: number) {
  return foundAt === null || foundAt.getTime() < phoneAddedAt;
}

export async function findByHash(
  database: Pick<Database, 'select'>,
  workspaceId: string,
  hashes: readonly { kind: FoundContactKind; hash: string }[],
) {
  const known = new Map<string, KnownContact>();
  const wanted = [...new Map(hashes.map((one) => [one.hash, one])).values()];
  for (const { items } of splitIntoBatches(wanted, batchSize)) {
    const kinds = items.map(({ kind }) => kind);
    const texts = items.map(({ hash }) => hash);
    const found = await database
      .select({
        hash: foundContacts.valueHash,
        source: foundContacts.source,
        foundAt: foundContacts.foundAt,
      })
      .from(foundContacts)
      .where(
        and(
          eq(foundContacts.workspaceId, workspaceId),
          sql`(${foundContacts.kind}, ${foundContacts.valueHash}) in (
            select * from unnest(${sql.param(kinds)}::found_contact_kind[], ${sql.param(texts)}::text[])
          )`,
        ),
      );
    for (const { hash, ...contact } of found) {
      known.set(hash, contact);
    }
  }
  return known;
}

export async function findFoundContacts(
  database: Pick<Database, 'select'>,
  workspaceId: string,
  contacts: readonly Contact[],
): Promise<(KnownContact | undefined)[]> {
  const spellings = contacts.map((contact) => hashSpellings(workspaceId, contact));
  const known = await findByHash(
    database,
    workspaceId,
    contacts.flatMap(({ kind }, index) => (spellings[index] ?? []).map((hash) => ({ kind, hash }))),
  );
  return spellings.map((hashes) =>
    hashes.map((hash) => known.get(hash)).find((found) => found !== undefined),
  );
}

export async function readFoundOrigins(
  database: Pick<Database, 'select'>,
  {
    workspaceId,
    columns,
    rows,
  }: {
    workspaceId: string;
    columns: readonly Pick<ListColumn, 'field'>[];
    rows: readonly (readonly string[])[];
  },
): Promise<RowOrigins[]> {
  const kinds = columns.map(({ field }) => findContactKind(field));
  const countryIndex = columns.findIndex(({ field }) => field === 'country');
  const cells = rows.flatMap((row, rowIndex) =>
    kinds.flatMap((kind, index) => {
      const value = row[index] ?? '';
      const country = row[countryIndex] ?? null;
      return kind === undefined || value === '' ? [] : [{ rowIndex, index, kind, value, country }];
    }),
  );
  const found = await findFoundContacts(database, workspaceId, cells);
  const origins = rows.map(() => columns.map((): string | null => null));
  for (const [place, { rowIndex, index }] of cells.entries()) {
    origins[rowIndex]?.splice(index, 1, found[place]?.source ?? null);
  }
  return origins;
}

async function clearEmailOrigins(
  transaction: Transaction,
  workspaceId: string,
  hashes: readonly string[],
) {
  const isConfirmed = (email: SQLWrapper) =>
    sql`hash_found_contact(${workspaceId}::uuid, 'email', ${email}) = any(${sql.param([...hashes])}::text[])`;
  const key = sql`${sheetColumns.key}::text`;
  await transaction.execute(sql`
    with cells as (
      select ${sheetRows.id} as id, array_agg(${key}) as keys
      from ${sheetRows}
      join ${sheets} on ${sheets.id} = ${sheetRows.sheetId}
      join ${sheetColumns} on ${sheetColumns.sheetId} = ${sheetRows.sheetId}
      where ${sheets.workspaceId} = ${workspaceId}::uuid
        and (${sheetColumns.field} is null or ${sheetColumns.field} in ('work_email', 'personal_email'))
        and ${sheetRows.origins} ? ${key}
        and ${isConfirmed(sql`${sheetRows.values} ->> ${key}`)}
      group by ${sheetRows.id}
    )
    update ${sheetRows}
    set origins = ${sheetRows.origins} - cells.keys, updated_at = clock_timestamp()
    from cells
    where ${sheetRows.id} = cells.id
  `);
  await transaction
    .update(leads)
    .set({ origins: sql`${leads.origins} - 'work_email'` })
    .where(
      and(
        eq(leads.workspaceId, workspaceId),
        sql`${leads.origins} ? 'work_email'`,
        isConfirmed(leads.workEmail),
      ),
    );
}

export async function forgetFoundContact(
  transaction: Transaction,
  workspaceId: string,
  emails: readonly string[],
): Promise<void> {
  const hashes = emails.flatMap((email) => hashContact(workspaceId, 'email', email) ?? []);
  const { rowCount } = await transaction
    .delete(foundContacts)
    .where(
      and(
        eq(foundContacts.workspaceId, workspaceId),
        eq(foundContacts.kind, 'email'),
        sql`${foundContacts.valueHash} = any(${sql.param(hashes)}::text[])`,
      ),
    );
  if ((rowCount ?? 0) > 0) {
    await clearEmailOrigins(transaction, workspaceId, hashes);
  }
}
