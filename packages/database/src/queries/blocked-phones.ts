import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { doNotContactPhones, leads } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { readInternationalPhone } from './international-phone.ts';

export type EntryPhone = { entryId: string; phone: string };

type PhoneRequest = { workspaceId: string; phones: readonly string[] };
type JoinedEntries = { workspaceId: string; into: string; from: readonly string[] };

function isOneOfPhones(phones: readonly string[]) {
  return sql`${doNotContactPhones.phone} = any(${sql.param([...phones])}::text[])`;
}

export async function findBlockedPhones(
  database: Pick<Database, 'select'>,
  { workspaceId, phones }: PhoneRequest,
): Promise<ReadonlySet<string>> {
  const found =
    phones.length === 0
      ? []
      : await database
          .select({ phone: doNotContactPhones.phone })
          .from(doNotContactPhones)
          .where(and(eq(doNotContactPhones.workspaceId, workspaceId), isOneOfPhones(phones)));
  return new Set(found.map(({ phone }) => phone));
}

export async function listMissingPhones(
  transaction: Transaction,
  workspaceId: string,
  phones: readonly EntryPhone[],
): Promise<EntryPhone[]> {
  const found = await transaction
    .select({ entryId: doNotContactPhones.entryId, phone: doNotContactPhones.phone })
    .from(doNotContactPhones)
    .where(
      and(
        eq(doNotContactPhones.workspaceId, workspaceId),
        isOneOfPhones(phones.map(({ phone }) => phone)),
      ),
    );
  const known = new Set(found.map(({ entryId, phone }) => `${entryId} ${phone}`));
  return phones.filter(({ entryId, phone }) => !known.has(`${entryId} ${phone}`));
}

export async function saveBlockedPhones(
  transaction: Transaction,
  workspaceId: string,
  phones: readonly EntryPhone[],
): Promise<void> {
  if (phones.length > 0) {
    await transaction
      .insert(doNotContactPhones)
      .values(phones.map((phone) => ({ ...phone, workspaceId })))
      .onConflictDoNothing();
  }
}

export async function joinBlockedPhones(
  transaction: Transaction,
  { workspaceId, into, from }: JoinedEntries,
): Promise<void> {
  const isJoined = and(
    eq(doNotContactPhones.workspaceId, workspaceId),
    isOneOf(doNotContactPhones.entryId, from),
  );
  await transaction
    .insert(doNotContactPhones)
    .select(
      transaction
        .select({
          workspaceId: doNotContactPhones.workspaceId,
          entryId: sql`${into}::uuid`.as('entry_id'),
          phone: doNotContactPhones.phone,
          createdAt: doNotContactPhones.createdAt,
        })
        .from(doNotContactPhones)
        .where(isJoined),
    )
    .onConflictDoNothing();
  await transaction.delete(doNotContactPhones).where(isJoined);
}

export async function listPhonesOfPeople(
  database: Pick<Database, 'select'>,
  personIds: readonly string[],
) {
  const found = await database
    .select({ personId: leads.personId, phone: leads.phone, country: leads.country })
    .from(leads)
    .where(and(isOneOf(leads.personId, personIds), isNotNull(leads.phone)));
  return found.flatMap(({ personId, phone, country }) => {
    const readable = phone === null ? null : readInternationalPhone(phone, country);
    return readable === null ? [] : [{ personId, phone: readable }];
  });
}
