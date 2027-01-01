import { findCountryCode } from '@swift-wing/shared';
import { and, eq, ne } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { Database } from '../create-database.ts';
import { leads, liveListLeads } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import type { PhoneReader } from './lead-phone.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;

export type OtherPlaces = { countries: readonly string[]; websites: readonly string[] };

const nowhere: OtherPlaces = { countries: [], websites: [] };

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
): (rowId: string) => OtherPlaces {
  const others = Map.groupBy(leadsElsewhere, ({ rowId }) => rowId);
  const listCountries = ({ country, phone }: OtherLead) => [
    ...[findCountryCode(country ?? '')].flatMap((home) => home ?? []),
    ...(readPhone({ country, phone })?.countries ?? []),
  ];
  return (rowId) => {
    const own = others.get(rowId);
    return own === undefined
      ? nowhere
      : {
          countries: [...new Set(own.flatMap(listCountries))],
          websites: [...new Set(own.flatMap(({ website }) => website ?? []))],
        };
  };
}
