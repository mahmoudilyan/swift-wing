import { findCountryCode, leadKeys } from '@swift-wing/shared';
import { and, eq, ne, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Database } from '../create-database.ts';
import { leads, liveListLeads } from '../schema/index.ts';
import { isStrongKey } from './do-not-contact.ts';
import { isOneOf } from './id-lists.ts';
import { listPeopleKeys } from './known-people.ts';
import type { PhoneReader } from './lead-phone.ts';
import type { LeadTexts } from './read-lead-values.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;

export type OtherPlace = {
  country: string | null;
  isCountryFound: boolean;
  phoneCountries: readonly string[];
  website: string | null;
};

export type FollowedLead = { rowId: string; lead: LeadTexts; isIndexed: boolean };

const placeFields = {
  country: leads.country,
  isCountryFound: sql<boolean>`${leads.origins} ? 'country'`.as('is_country_found'),
  phone: leads.phone,
  website: leads.companyDomain,
};

function selectMembers(database: Reader, rowIds: readonly string[]) {
  return unionAll(
    database
      .select({
        rowId: liveListLeads.rowId,
        personId: liveListLeads.personId,
        sourceRowId: liveListLeads.sourceRowId,
      })
      .from(liveListLeads)
      .where(isOneOf(liveListLeads.rowId, rowIds)),
    database
      .select({ rowId: leads.rowId, personId: leads.personId, sourceRowId: leads.rowId })
      .from(leads)
      .where(isOneOf(leads.rowId, rowIds)),
  ).as('members');
}

function listByRow(database: Reader, rowIds: readonly string[]) {
  const members = selectMembers(database, rowIds);
  return database
    .selectDistinct({ rowId: members.rowId, ...placeFields })
    .from(members)
    .innerJoin(
      leads,
      and(eq(leads.personId, members.personId), ne(leads.rowId, members.sourceRowId)),
    );
}

type OtherLead = Awaited<ReturnType<typeof listByRow>>[number];

async function listByKeys(
  database: Reader,
  workspaceId: string,
  followed: readonly FollowedLead[],
): Promise<OtherLead[]> {
  const textOf = ({ kind, key }: { kind: string; key: string }) => `${kind} ${key}`;
  const keyed = followed.map(({ lead, rowId }) => {
    const keys = leadKeys(lead);
    const strong = keys.filter(isStrongKey);
    return { rowId, keys: strong.length === 0 ? keys : strong };
  });
  const known = await listPeopleKeys(database, {
    workspaceId,
    keys: keyed.flatMap(({ keys }) => keys),
  });
  const people = new Map(known.map(({ personId, ...key }) => [textOf(key), personId]));
  const places = await database
    .selectDistinct({ personId: leads.personId, ...placeFields })
    .from(leads)
    .where(isOneOf(leads.personId, [...new Set(people.values())]));
  const placesOf = Map.groupBy(places, ({ personId }) => personId);
  return keyed.flatMap(({ keys, rowId }) => {
    const personIds = new Set(keys.flatMap((key) => people.get(textOf(key)) ?? []));
    return [...personIds].flatMap((personId) =>
      (placesOf.get(personId) ?? []).map(({ country, isCountryFound, phone, website }) => ({
        ...{ rowId, country, isCountryFound, phone, website },
      })),
    );
  });
}

export async function listOtherLeads(
  database: Reader,
  workspaceId: string,
  followed: readonly FollowedLead[],
): Promise<OtherLead[]> {
  const indexed = followed.filter(({ isIndexed }) => isIndexed);
  const others = followed.filter(({ isIndexed }) => !isIndexed);
  const found = await Promise.all([
    indexed.length === 0
      ? []
      : listByRow(
          database,
          indexed.map(({ rowId }) => rowId),
        ),
    others.length === 0 ? [] : listByKeys(database, workspaceId, others),
  ]);
  return found.flat();
}

export function groupOtherPlaces(
  leadsElsewhere: readonly OtherLead[],
  readPhone: PhoneReader,
): (rowId: string) => OtherPlace[] {
  const others = Map.groupBy(leadsElsewhere, ({ rowId }) => rowId);
  return (rowId) =>
    (others.get(rowId) ?? []).map(({ country, isCountryFound, phone, website }) => ({
      country: findCountryCode(country ?? '') ?? null,
      isCountryFound,
      phoneCountries: readPhone({ country, phone })?.countries ?? [],
      website,
    }));
}
