import { randomUUID } from 'node:crypto';
import { companyKeys, leadKeys, strongKeyKinds } from '@swift-wing/shared';
import type { LeadKey } from '@swift-wing/shared';
import { and, countDistinct, eq, inArray, isNull, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Database, Transaction } from '../create-database.ts';
import {
  doNotContact,
  doNotContactPhones,
  leads,
  liveListLeads,
  personKeys,
  runCells,
  runs,
  sheetRows,
  sheets,
} from '../schema/index.ts';
import {
  findBlockedPhones,
  joinBlockedPhones,
  listMissingPhones,
  listPhonesOfPeople,
  saveBlockedPhones,
} from './blocked-phones.ts';
import { isOneOf, unnestKeys } from './id-lists.ts';
import { readInternationalPhone } from './international-phone.ts';
import { listColumns, readFieldKeys } from './list-columns.ts';
import { readLeadValues } from './read-lead-values.ts';
import type { LeadTexts } from './read-lead-values.ts';
import { ownsRun } from './run-reference.ts';
import type { RunReference } from './run-reference.ts';
import { findSheet } from './sheets.ts';

type KeyRequest = { workspaceId: string; keys: readonly LeadKey[] };

type EntryKey = LeadKey & Pick<typeof doNotContact.$inferSelect, 'entryId' | 'toldApartBy'>;

export type DoNotContactEntries = {
  findByStrongKey: (keys: readonly LeadKey[]) => string[];
  find: (keys: readonly LeadKey[]) => string | undefined;
  isListed: (key: LeadKey) => boolean;
};

export function isStrongKey({ kind }: LeadKey) {
  return strongKeyKinds.includes(kind);
}

function toText({ kind, key }: LeadKey) {
  return `${kind} ${key}`;
}

export async function hasDoNotContact(database: Pick<Database, 'select'>, workspaceId: string) {
  const found = await database
    .select({ entryId: doNotContact.entryId })
    .from(doNotContact)
    .where(eq(doNotContact.workspaceId, workspaceId))
    .limit(1);
  return found.length > 0;
}

function readEntries(entryKeys: readonly EntryKey[]): DoNotContactEntries {
  const byKey = new Map(entryKeys.map((entryKey) => [toText(entryKey), entryKey]));
  const listSame = (keys: readonly LeadKey[]) =>
    keys.flatMap((key) => byKey.get(toText(key)) ?? []);
  const findByStrongKey = (keys: readonly LeadKey[]) => [
    ...new Set(listSame(keys.filter(isStrongKey)).map(({ entryId }) => entryId)),
  ];
  return {
    findByStrongKey,
    find(keys) {
      const [sameByStrongKey] = findByStrongKey(keys);
      const sameByName = listSame(keys).find(
        ({ toldApartBy }) => !keys.some(({ kind }) => toldApartBy.includes(kind)),
      );
      return sameByStrongKey ?? sameByName?.entryId;
    },
    isListed: (key) => byKey.has(toText(key)),
  };
}

export async function findDoNotContact(
  database: Pick<Database, 'select'>,
  { workspaceId, keys }: KeyRequest,
): Promise<DoNotContactEntries> {
  const { entryId, kind, key, toldApartBy } = doNotContact;
  const found =
    keys.length === 0
      ? []
      : await database
          .select({ entryId, kind, key, toldApartBy })
          .from(doNotContact)
          .innerJoin(unnestKeys(keys), sql`${kind} = wanted.kind and ${key} = wanted.key`)
          .where(eq(doNotContact.workspaceId, workspaceId));
  return readEntries(found);
}

export async function listDoNotContactEmails(
  database: Pick<Database, 'select'>,
  workspaceId: string,
): Promise<string[]> {
  const found = await database
    .select({ email: doNotContact.key })
    .from(doNotContact)
    .where(and(eq(doNotContact.workspaceId, workspaceId), eq(doNotContact.kind, 'email')));
  return found.map(({ email }) => email);
}

export async function isDoNotContact(
  database: Pick<Database, 'select'>,
  { workspaceId, leadKeys: keys }: { workspaceId: string; leadKeys: readonly LeadKey[] },
): Promise<boolean> {
  return (await findDoNotContact(database, { workspaceId, keys })).find(keys) !== undefined;
}

export async function countDoNotContact(database: Pick<Database, 'select'>, workspaceId: string) {
  const entries = unionAll(
    database
      .select({ entryId: doNotContact.entryId })
      .from(doNotContact)
      .where(eq(doNotContact.workspaceId, workspaceId)),
    database
      .select({ entryId: doNotContactPhones.entryId })
      .from(doNotContactPhones)
      .where(eq(doNotContactPhones.workspaceId, workspaceId)),
  ).as('entries');
  const [found] = await database.select({ total: countDistinct(entries.entryId) }).from(entries);
  return found?.total ?? 0;
}

async function joinEntries(
  transaction: Transaction,
  { workspaceId, into, from }: { workspaceId: string; into: string; from: readonly string[] },
) {
  if (from.length > 0) {
    await joinBlockedPhones(transaction, { workspaceId, into, from });
    await transaction
      .update(doNotContact)
      .set({ entryId: into })
      .where(and(eq(doNotContact.workspaceId, workspaceId), isOneOf(doNotContact.entryId, from)));
  }
}

type NewEntry = {
  workspaceId: string;
  leadKeys: readonly LeadKey[];
  knownBy?: readonly LeadKey[];
  phones?: readonly string[];
};

function lockDoNotContact(transaction: Transaction, workspaceId: string) {
  return transaction.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`do-not-contact ${workspaceId}`}, 0))`,
  );
}

async function listStrongKinds(
  transaction: Transaction,
  { workspaceId, keys, entryId }: KeyRequest & { entryId: string },
) {
  const found = await transaction
    .selectDistinct({ kind: doNotContact.kind })
    .from(doNotContact)
    .where(
      and(
        eq(doNotContact.workspaceId, workspaceId),
        eq(doNotContact.entryId, entryId),
        inArray(doNotContact.kind, [...strongKeyKinds]),
      ),
    );
  return [...new Set([...found, ...keys.filter(isStrongKey)].map(({ kind }) => kind))];
}

async function openEntry(
  transaction: Transaction,
  { workspaceId, keys, knownBy }: KeyRequest & { knownBy: readonly LeadKey[] },
): Promise<string> {
  const known = [...keys, ...knownBy];
  const entries = await findDoNotContact(transaction, { workspaceId, keys: known });
  const [into = entries.find(known) ?? randomUUID(), ...from] = entries.findByStrongKey(known);
  await joinEntries(transaction, { workspaceId, into, from });
  const strongKinds = await listStrongKinds(transaction, { workspaceId, keys, entryId: into });
  await transaction
    .insert(doNotContact)
    .values(
      keys.map((key) => ({
        ...{ ...key, workspaceId, entryId: into },
        toldApartBy: isStrongKey(key) ? [] : strongKinds,
      })),
    )
    .onConflictDoNothing();
  return into;
}

async function listNewPhones(
  transaction: Transaction,
  { workspaceId, phones }: { workspaceId: string; phones: readonly string[] },
) {
  const blocked = await findBlockedPhones(transaction, { workspaceId, phones });
  return phones.filter((phone) => !blocked.has(phone));
}

export function addToDoNotContact(
  database: Database | Transaction,
  { workspaceId, leadKeys: keys, knownBy = [], phones: given = [] }: NewEntry,
): Promise<boolean> {
  const phones = [...new Set(given.flatMap((phone) => readInternationalPhone(phone, null) ?? []))];
  return database.transaction(async (transaction) => {
    if (keys.length === 0 && phones.length === 0) {
      return false;
    }
    await lockDoNotContact(transaction, workspaceId);
    const hasKeys = keys.length > 0;
    const entryId = hasKeys
      ? await openEntry(transaction, { workspaceId, keys, knownBy })
      : randomUUID();
    const added = hasKeys ? phones : await listNewPhones(transaction, { workspaceId, phones });
    await saveBlockedPhones(
      transaction,
      workspaceId,
      added.map((phone) => ({ entryId, phone })),
    );
    return true;
  });
}

type ReachableLead = { keys: readonly LeadKey[]; phone: string | null };

async function findPhonesOfEntries(
  transaction: Transaction,
  { workspaceId, leads: reachable }: { workspaceId: string; leads: readonly ReachableLead[] },
) {
  const keys = reachable.flatMap((lead) => lead.keys);
  const entries = await findDoNotContact(transaction, { workspaceId, keys });
  const phones = reachable.flatMap(({ keys: own, phone }) => {
    const entryId = entries.find(own);
    return entryId === undefined || phone === null ? [] : [{ entryId, phone }];
  });
  return phones.length === 0 ? [] : listMissingPhones(transaction, workspaceId, phones);
}

export async function addPhonesOfEntries(
  transaction: Transaction,
  request: { workspaceId: string; leads: readonly ReachableLead[] },
): Promise<void> {
  const reachable = request.leads.filter(({ phone }) => phone !== null);
  const { workspaceId } = request;
  if ((await findPhonesOfEntries(transaction, { workspaceId, leads: reachable })).length === 0) {
    return;
  }
  await lockDoNotContact(transaction, workspaceId);
  const phones = await findPhonesOfEntries(transaction, { workspaceId, leads: reachable });
  await saveBlockedPhones(transaction, workspaceId, phones);
}

export function listKeysOfPeople(database: Pick<Database, 'select'>, personIds: readonly string[]) {
  return database
    .select({ personId: personKeys.personId, kind: personKeys.kind, key: personKeys.key })
    .from(personKeys)
    .where(isOneOf(personKeys.personId, personIds));
}

async function readKnownPeople(database: Database, rowIds: readonly string[]) {
  const [indexed, live] = await Promise.all([
    database
      .select({ rowId: leads.rowId, personId: leads.personId })
      .from(leads)
      .where(isOneOf(leads.rowId, rowIds)),
    database
      .select({ rowId: liveListLeads.rowId, personId: liveListLeads.personId })
      .from(liveListLeads)
      .where(isOneOf(liveListLeads.rowId, rowIds)),
  ]);
  const people = [...indexed, ...live];
  const everyone = people.map(({ personId }) => personId);
  const [keys, phones] = await Promise.all([
    listKeysOfPeople(database, everyone),
    listPhonesOfPeople(database, everyone),
  ]);
  return (rowId: string) => {
    const personIds = people.filter((person) => person.rowId === rowId).map((p) => p.personId);
    const isSame = ({ personId }: { personId: string }) => personIds.includes(personId);
    return {
      strongKeys: keys
        .filter((key) => isSame(key) && isStrongKey(key))
        .map(({ kind, key }) => ({ kind, key })),
      phones: phones.filter(isSame).map(({ phone }) => phone),
    };
  };
}

function readPhones(...leads: readonly Pick<LeadTexts, 'country' | 'phone'>[]) {
  return leads.flatMap(({ country, phone }) =>
    phone === null ? [] : (readInternationalPhone(phone, country) ?? []),
  );
}

export async function addLeadsToDoNotContact(
  database: Database,
  {
    workspaceId,
    sheetId,
    rowIds,
  }: { workspaceId: string; sheetId: string; rowIds: readonly string[] },
): Promise<number | undefined> {
  if ((await findSheet(database, { workspaceId, sheetId })) === undefined) {
    return undefined;
  }
  const [columns, rows, readKnown] = await Promise.all([
    listColumns(database, sheetId),
    database
      .select({ id: sheetRows.id, values: sheetRows.values })
      .from(sheetRows)
      .where(
        and(
          eq(sheetRows.sheetId, sheetId),
          isOneOf(sheetRows.id, rowIds),
          isNull(sheetRows.deletedAt),
        ),
      ),
    readKnownPeople(database, rowIds),
  ]);
  const fieldKeys = readFieldKeys(columns);
  let total = 0;
  for (const { id, values } of rows) {
    const lead = readLeadValues(values, fieldKeys);
    const ownKeys = lead.name === null && lead.linkedin_url === null ? companyKeys(lead) : [];
    const { phones, strongKeys } = readKnown(id);
    const isAdded = await addToDoNotContact(database, {
      workspaceId,
      leadKeys: [...leadKeys(lead), ...ownKeys, ...strongKeys],
      phones: [...readPhones(lead), ...phones],
    });
    total += isAdded ? 1 : 0;
  }
  return total;
}

type RunLead = RunReference & { rowId: string };

async function readRunLead(database: Database, { rowId, ...reference }: RunLead) {
  const [lead] = await database
    .select({ sheetId: runCells.sheetId, inputs: runCells.inputs, values: sheetRows.values })
    .from(runCells)
    .innerJoin(sheetRows, eq(sheetRows.id, runCells.rowId))
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(and(ownsRun(reference), eq(runCells.rowId, rowId)));
  if (lead === undefined) {
    return { leadKeys: [], phones: [] };
  }
  const [columns, readKnown] = await Promise.all([
    listColumns(database, lead.sheetId),
    readKnownPeople(database, [rowId]),
  ]);
  const { domain, ...inputs } = lead.inputs ?? {};
  const texts = readLeadValues(lead.values, readFieldKeys(columns));
  const { phones, strongKeys } = readKnown(rowId);
  return {
    leadKeys: [
      ...leadKeys({ ...inputs, company_domain: domain ?? null }),
      ...leadKeys(texts),
      ...strongKeys,
    ],
    phones: [...readPhones(texts), ...phones],
  };
}

export async function addRunLeadToDoNotContact(
  database: Database,
  lead: RunLead,
): Promise<boolean> {
  const { workspaceId } = lead;
  return addToDoNotContact(database, { workspaceId, ...(await readRunLead(database, lead)) });
}

export async function isRunLeadDoNotContact(database: Database, lead: RunLead): Promise<boolean> {
  const { leadKeys: keys } = await readRunLead(database, lead);
  return isDoNotContact(database, { workspaceId: lead.workspaceId, leadKeys: keys });
}
