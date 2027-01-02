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

function findLeadsElsewhere(database: Reader, rowIds: readonly string[]) {
  const members = unionAll(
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
      and(eq(leads.personId, members.personId), ne(leads.rowId, members.sourceRowId)),
    );
}

type OtherLead = Awaited<ReturnType<typeof findLeadsElsewhere>>[number];

export function listOtherLeads(database: Reader, rowIds: readonly string[]): Promise<OtherLead[]> {
  return rowIds.length === 0 ? Promise.resolve([]) : findLeadsElsewhere(database, rowIds).execute();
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
