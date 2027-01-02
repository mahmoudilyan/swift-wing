import { findCountryCode } from '@swift-wing/shared';
import { and, eq, ne, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Database } from '../create-database.ts';
import { leads, liveListLeads } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import type { PhoneReader } from './lead-phone.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;

export type OtherPlace = {
  country: string | null;
  isCountryFound: boolean;
  phoneCountries: readonly string[];
  website: string | null;
};

export type FollowedRow = { id: string; isListDeleted: boolean };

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

function findLeadsElsewhere(
  database: Reader,
  rowIds: readonly string[],
  { countsSource }: { countsSource: boolean },
) {
  const members = selectMembers(database, rowIds);
  return database
    .selectDistinct({
      rowId: members.rowId,
      country: leads.country,
      isCountryFound: sql<boolean>`${leads.origins} ? 'country'`.as('is_country_found'),
      phone: leads.phone,
      website: leads.companyDomain,
    })
    .from(members)
    .innerJoin(
      leads,
      and(
        eq(leads.personId, members.personId),
        countsSource ? undefined : ne(leads.rowId, members.sourceRowId),
      ),
    );
}

type OtherLead = Awaited<ReturnType<typeof findLeadsElsewhere>>[number];

function readIds(rows: readonly FollowedRow[], isDeleted: boolean) {
  return rows.filter(({ isListDeleted }) => isListDeleted === isDeleted).map(({ id }) => id);
}

export async function listOtherLeads(
  database: Reader,
  rows: readonly FollowedRow[],
): Promise<OtherLead[]> {
  const [live, deleted] = [readIds(rows, false), readIds(rows, true)];
  const found = await Promise.all([
    live.length === 0 ? [] : findLeadsElsewhere(database, live, { countsSource: false }),
    deleted.length === 0 ? [] : findLeadsElsewhere(database, deleted, { countsSource: true }),
  ]);
  return found.flat();
}

export async function findLostRows(
  database: Reader,
  rows: readonly FollowedRow[],
): Promise<ReadonlySet<string>> {
  const deleted = readIds(rows, true);
  if (deleted.length === 0) {
    return new Set();
  }
  const members = selectMembers(database, deleted);
  const known = await database.selectDistinct({ rowId: members.rowId }).from(members);
  const knownIds = new Set(known.map(({ rowId }) => rowId));
  return new Set(deleted.filter((id) => !knownIds.has(id)));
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
