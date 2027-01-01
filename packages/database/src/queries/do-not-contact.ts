import { randomUUID } from 'node:crypto';
import { companyKeys, createLeadKeyIndex, leadKeys, strongKeyKinds } from '@swift-wing/shared';
import type { LeadKey } from '@swift-wing/shared';
import { and, countDistinct, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  doNotContact,
  leads,
  liveListLeads,
  personKeys,
  runCells,
  runs,
  sheetRows,
  sheets,
} from '../schema/index.ts';
import { isOneOf, unnestKeys } from './id-lists.ts';
import { listColumns, readFieldKeys } from './list-columns.ts';
import { readLeadValues } from './read-lead-values.ts';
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
  const [found] = await database
    .select({ total: countDistinct(doNotContact.entryId) })
    .from(doNotContact)
    .where(eq(doNotContact.workspaceId, workspaceId));
  return found?.total ?? 0;
}

async function joinEntries(
  transaction: Transaction,
  { workspaceId, into, from }: { workspaceId: string; into: string; from: readonly string[] },
) {
  if (from.length > 0) {
    await transaction
      .update(doNotContact)
      .set({ entryId: into })
      .where(and(eq(doNotContact.workspaceId, workspaceId), isOneOf(doNotContact.entryId, from)));
  }
}

export function addToDoNotContact(
  database: Database | Transaction,
  { workspaceId, leadKeys: keys }: { workspaceId: string; leadKeys: readonly LeadKey[] },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    if (keys.length === 0) {
      return false;
    }
    await transaction.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`do-not-contact ${workspaceId}`}, 0))`,
    );
    const entries = await findDoNotContact(transaction, { workspaceId, keys });
    const [into = entries.find(keys) ?? randomUUID(), ...from] = entries.findByStrongKey(keys);
    await joinEntries(transaction, { workspaceId, into, from });
    await transaction
      .insert(doNotContact)
      .values(keys.map((key) => ({ ...key, workspaceId, entryId: into })))
      .onConflictDoNothing();
    return true;
  });
}

async function listStrongKeys(database: Database, rowIds: readonly string[]) {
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
  const keys = await database
    .select({ personId: personKeys.personId, kind: personKeys.kind, key: personKeys.key })
    .from(personKeys)
    .where(
      and(
        isOneOf(
          personKeys.personId,
          people.map(({ personId }) => personId),
        ),
        inArray(personKeys.kind, [...strongKeyKinds]),
      ),
    );
  return (rowId: string) => {
    const personIds = people.filter((person) => person.rowId === rowId).map((p) => p.personId);
    return keys
      .filter(({ personId }) => personIds.includes(personId))
      .map(({ kind, key }) => ({ kind, key }));
  };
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
  const [columns, rows, strongKeysOf] = await Promise.all([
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
    listStrongKeys(database, rowIds),
  ]);
  const fieldKeys = readFieldKeys(columns);
  let total = 0;
  for (const { id, values } of rows) {
    const lead = readLeadValues(values, fieldKeys);
    const ownKeys = lead.name === null && lead.linkedin_url === null ? companyKeys(lead) : [];
    const keys = [...leadKeys(lead), ...ownKeys, ...strongKeysOf(id)];
    const isAdded = await addToDoNotContact(database, { workspaceId, leadKeys: keys });
    total += isAdded ? 1 : 0;
  }
  return total;
}

type RunLead = RunReference & { rowId: string };

async function listRunLeadKeys(database: Database, { rowId, ...reference }: RunLead) {
  const [lead] = await database
    .select({ sheetId: runCells.sheetId, inputs: runCells.inputs, values: sheetRows.values })
    .from(runCells)
    .innerJoin(sheetRows, eq(sheetRows.id, runCells.rowId))
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(and(ownsRun(reference), eq(runCells.rowId, rowId)));
  if (lead === undefined) {
    return [];
  }
  const [columns, strongKeysOf] = await Promise.all([
    listColumns(database, lead.sheetId),
    listStrongKeys(database, [rowId]),
  ]);
  const { domain, ...inputs } = lead.inputs ?? {};
  return [
    ...leadKeys({ ...inputs, company_domain: domain ?? null }),
    ...leadKeys(readLeadValues(lead.values, readFieldKeys(columns))),
    ...strongKeysOf(rowId),
  ];
}

export async function addRunLeadToDoNotContact(
  database: Database,
  lead: RunLead,
): Promise<boolean> {
  return addToDoNotContact(database, {
    workspaceId: lead.workspaceId,
    leadKeys: await listRunLeadKeys(database, lead),
  });
}

export async function isRunLeadDoNotContact(database: Database, lead: RunLead): Promise<boolean> {
  return isDoNotContact(database, {
    workspaceId: lead.workspaceId,
    leadKeys: await listRunLeadKeys(database, lead),
  });
}
