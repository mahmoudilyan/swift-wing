import { randomUUID } from 'node:crypto';
import { companyKeys, createLeadKeyIndex, leadKeys, strongKeyKinds } from '@swift-wing/shared';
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

async function listEntryKeys(
  database: Pick<Database, 'select'>,
  { workspaceId, keys }: KeyRequest,
) {
  const matching = database
    .select({ entryId: doNotContact.entryId })
    .from(doNotContact)
    .innerJoin(
      unnestKeys(keys),
      sql`${doNotContact.kind} = wanted.kind and ${doNotContact.key} = wanted.key`,
    )
    .where(eq(doNotContact.workspaceId, workspaceId));
  return keys.length === 0
    ? []
    : database
        .select({ entryId: doNotContact.entryId, kind: doNotContact.kind, key: doNotContact.key })
        .from(doNotContact)
        .where(
          and(eq(doNotContact.workspaceId, workspaceId), inArray(doNotContact.entryId, matching)),
        );
}

export async function hasDoNotContact(database: Pick<Database, 'select'>, workspaceId: string) {
  const found = await database
    .select({ entryId: doNotContact.entryId })
    .from(doNotContact)
    .where(eq(doNotContact.workspaceId, workspaceId))
    .limit(1);
  return found.length > 0;
}

export async function findDoNotContact(database: Pick<Database, 'select'>, request: KeyRequest) {
  const entries = createLeadKeyIndex<string>();
  for (const { entryId, ...key } of await listEntryKeys(database, request)) {
    entries.add(entryId, [key]);
  }
  return entries;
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
  phones?: readonly string[];
};

function lockDoNotContact(transaction: Transaction, workspaceId: string) {
  return transaction.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`do-not-contact ${workspaceId}`}, 0))`,
  );
}

async function openEntry(
  transaction: Transaction,
  { workspaceId, keys }: KeyRequest,
): Promise<string> {
  const entries = await findDoNotContact(transaction, { workspaceId, keys });
  const [into = entries.find(keys) ?? randomUUID(), ...from] = entries.findByStrongKey(keys);
  await joinEntries(transaction, { workspaceId, into, from });
  await transaction
    .insert(doNotContact)
    .values(keys.map((key) => ({ ...key, workspaceId, entryId: into })))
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
  { workspaceId, leadKeys: keys, phones: given = [] }: NewEntry,
): Promise<boolean> {
  const phones = [...new Set(given.flatMap((phone) => readInternationalPhone(phone, null) ?? []))];
  return database.transaction(async (transaction) => {
    if (keys.length === 0 && phones.length === 0) {
      return false;
    }
    await lockDoNotContact(transaction, workspaceId);
    const hasKeys = keys.length > 0;
    const entryId = hasKeys ? await openEntry(transaction, { workspaceId, keys }) : randomUUID();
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

export function listStrongKeys(database: Pick<Database, 'select'>, personIds: readonly string[]) {
  return database
    .select({ personId: personKeys.personId, kind: personKeys.kind, key: personKeys.key })
    .from(personKeys)
    .where(
      and(isOneOf(personKeys.personId, personIds), inArray(personKeys.kind, [...strongKeyKinds])),
    );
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
    listStrongKeys(database, everyone),
    listPhonesOfPeople(database, everyone),
  ]);
  return (rowId: string) => {
    const personIds = people.filter((person) => person.rowId === rowId).map((p) => p.personId);
    const isSame = ({ personId }: { personId: string }) => personIds.includes(personId);
    return {
      strongKeys: keys.filter(isSame).map(({ kind, key }) => ({ kind, key })),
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
