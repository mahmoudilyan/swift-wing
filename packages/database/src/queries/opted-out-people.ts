import { leadKeys } from '@swift-wing/shared';
import type { LeadKey } from '@swift-wing/shared';
import { and, eq, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../create-database.ts';
import { doNotContact, leads, liveListLeads, personKeys } from '../schema/index.ts';
import { listKeysOfPeople } from './do-not-contact.ts';
import { isOneOf } from './id-lists.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;

async function listOptedOutPeople(database: Reader, workspaceId: string) {
  const own = alias(personKeys, 'own');
  const toldApart = database
    .select({ key: own.key })
    .from(own)
    .where(
      and(
        eq(own.personId, personKeys.personId),
        sql`${own.kind} = any(${doNotContact.toldApartBy})`,
      ),
    );
  const found = await database
    .selectDistinct({ personId: personKeys.personId })
    .from(personKeys)
    .innerJoin(
      doNotContact,
      and(
        eq(doNotContact.workspaceId, personKeys.workspaceId),
        eq(doNotContact.kind, personKeys.kind),
        eq(doNotContact.key, personKeys.key),
      ),
    )
    .where(and(eq(doNotContact.workspaceId, workspaceId), notExists(toldApart)));
  return found.map(({ personId }) => personId);
}

export type OptedOutPeople = { rowIds: ReadonlySet<string>; keys: readonly LeadKey[] };

export async function readOptedOutPeople(
  database: Reader,
  workspaceId: string,
): Promise<OptedOutPeople> {
  const people = await listOptedOutPeople(database, workspaceId);
  if (people.length === 0) {
    return { rowIds: new Set(), keys: [] };
  }
  const [known, keys, copies] = await Promise.all([
    database
      .select({
        rowId: leads.rowId,
        lead: { name: leads.name, company: leads.company, company_domain: leads.companyDomain },
      })
      .from(leads)
      .where(isOneOf(leads.personId, people)),
    listKeysOfPeople(database, people),
    database
      .select({ rowId: liveListLeads.rowId })
      .from(liveListLeads)
      .where(isOneOf(liveListLeads.personId, people)),
  ]);
  return {
    rowIds: new Set([...known, ...copies].map(({ rowId }) => rowId)),
    keys: [
      ...keys.map(({ kind, key }) => ({ kind, key })),
      ...known.flatMap(({ lead }) => leadKeys(lead)),
    ],
  };
}
