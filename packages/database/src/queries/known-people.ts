import { createLeadKeyIndex, leadKeys } from '@swift-wing/shared';
import type { FoundPerson, LeadKey } from '@swift-wing/shared';
import { and, eq, exists, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { leads, personKeys } from '../schema/index.ts';
import { findDoNotContact } from './do-not-contact.ts';
import { unnestKeys } from './id-lists.ts';

type KeyRequest = { workspaceId: string; keys: readonly LeadKey[] };

export async function listPeopleKeys(
  database: Pick<Database, 'select'>,
  { workspaceId, keys }: KeyRequest,
  condition?: SQL,
) {
  const matching = database
    .select({ personId: personKeys.personId })
    .from(personKeys)
    .innerJoin(
      unnestKeys(keys),
      sql`${personKeys.kind} = wanted.kind and ${personKeys.key} = wanted.key`,
    )
    .where(eq(personKeys.workspaceId, workspaceId));
  return keys.length === 0
    ? []
    : database
        .select({ personId: personKeys.personId, kind: personKeys.kind, key: personKeys.key })
        .from(personKeys)
        .where(
          and(
            eq(personKeys.workspaceId, workspaceId),
            inArray(personKeys.personId, matching),
            condition,
          ),
        );
}

export async function findKnownPeople(
  database: Pick<Database, 'select'>,
  { sheetId, ...request }: KeyRequest & { sheetId?: string },
) {
  const theirLeads = database
    .select({ rowId: leads.rowId })
    .from(leads)
    .where(
      and(
        eq(leads.personId, personKeys.personId),
        sheetId === undefined ? undefined : eq(leads.sheetId, sheetId),
      ),
    );
  const known = createLeadKeyIndex<string>();
  for (const { personId, ...key } of await listPeopleKeys(database, request, exists(theirLeads))) {
    known.add(personId, [key]);
  }
  return known;
}

export type LeaveOut = { leaveOutKnown: boolean; leaveOutDoNotContact: boolean };

export function readPersonKeys({ name, company, linkedinUrl }: FoundPerson) {
  return leadKeys({ name, company, linkedin_url: linkedinUrl });
}

export async function leaveOutPeople(
  database: Pick<Database, 'select'>,
  {
    workspaceId,
    people,
    leaveOutKnown,
    leaveOutDoNotContact,
  }: LeaveOut & { workspaceId: string; people: readonly FoundPerson[] },
): Promise<FoundPerson[]> {
  const keyed = people.map((person) => ({ person, keys: readPersonKeys(person) }));
  const request = { workspaceId, keys: keyed.flatMap(({ keys }) => keys) };
  const indexes = [
    ...(leaveOutKnown ? [await findKnownPeople(database, request)] : []),
    ...(leaveOutDoNotContact ? [await findDoNotContact(database, request)] : []),
  ];
  return keyed
    .filter(({ keys }) => indexes.every((index) => index.find(keys) === undefined))
    .map(({ person }) => person);
}
