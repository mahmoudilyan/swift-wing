import type { DetailOrigins } from '@swift-wing/shared';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { leads, liveListLeads, sheetRows, sheets } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import type { LeadTexts } from './read-lead-values.ts';

export type SourceLead = { rowId: string; lead: LeadTexts; origins: DetailOrigins };

export async function findSourceLeads(
  database: Pick<Database, 'select'>,
  rowIds: readonly string[],
): Promise<ReadonlyMap<string, SourceLead>> {
  if (rowIds.length === 0) {
    return new Map();
  }
  const found = await database
    .select({
      copyId: liveListLeads.rowId,
      rowId: leads.rowId,
      origins: leads.origins,
      lead: {
        name: leads.name,
        company: leads.company,
        job_title: leads.jobTitle,
        company_domain: leads.companyDomain,
        country: leads.country,
        industry: leads.industry,
        company_size: sql<string | null>`${leads.companySize}::text`,
        linkedin_url: leads.linkedinUrl,
        work_email: leads.workEmail,
        phone: leads.phone,
        agreed_to_ads_on: leads.agreedToAdsOn,
        ads_agreement: leads.adsAgreement,
      },
    })
    .from(liveListLeads)
    .innerJoin(leads, eq(leads.rowId, liveListLeads.sourceRowId))
    .innerJoin(sheetRows, and(eq(sheetRows.id, leads.rowId), isNull(sheetRows.deletedAt)))
    .innerJoin(sheets, and(eq(sheets.id, leads.sheetId), isNull(sheets.deletedAt)))
    .where(isOneOf(liveListLeads.rowId, rowIds));
  return new Map(found.map(({ copyId, ...source }) => [copyId, source]));
}
