import { maximumListLeads, originFields } from '@swift-wing/shared';
import type { LeadField, RuleGroup } from '@swift-wing/shared';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../create-database.ts';
import { leads, liveListLeads, sheetColumns, sheetRows } from '../schema/index.ts';
import { matchesRules } from './lead-rules.ts';
import type { FieldKeys } from './list-columns.ts';

type Reader = Pick<Database, 'select' | 'selectDistinctOn'>;

export type LiveList = { sheetId: string; workspaceId: string; rules: RuleGroup };

const fieldValues: Record<LeadField, SQL> = {
  name: sql`${leads.name}`,
  company: sql`${leads.company}`,
  job_title: sql`${leads.jobTitle}`,
  company_domain: sql`${leads.companyDomain}`,
  country: sql`${leads.country}`,
  industry: sql`${leads.industry}`,
  company_size: sql`case when ${leads.companySize} is not null
    then btrim(${sheetRows.values} ->> ${sheetColumns.key}::text) end`,
  linkedin_url: sql`${leads.linkedinUrl}`,
  work_email: sql`${leads.workEmail}`,
  phone: sql`${leads.phone}`,
  agreed_to_ads_on: sql`to_char(${leads.agreedToAdsOn}, 'YYYY-MM-DD')`,
  ads_agreement: sql`${leads.adsAgreement}`,
};

function buildValues(fieldKeys: FieldKeys) {
  const pairs = [...fieldKeys].map(
    ([field, key]) => sql`${String(key)}::text, ${fieldValues[field]}`,
  );
  return sql<
    Record<string, string>
  >`jsonb_strip_nulls(jsonb_build_object(${sql.join(pairs, sql`, `)}))`;
}

function buildOrigins(fieldKeys: FieldKeys) {
  const pairs = originFields.flatMap((field) => {
    const key = fieldKeys.get(field);
    return key === undefined
      ? []
      : [sql`${String(key)}::text, ${leads.origins} ->> ${field}::text`];
  });
  return sql<
    Record<string, string>
  >`jsonb_strip_nulls(jsonb_build_object(${sql.join(pairs, sql`, `)}))`;
}

function selectWanted(
  database: Reader,
  { sheetId, workspaceId, rules }: LiveList,
  fieldKeys: FieldKeys,
) {
  const matching = database
    .selectDistinctOn([leads.personId], {
      personId: leads.personId,
      rowId: leads.rowId,
    })
    .from(leads)
    .leftJoin(
      liveListLeads,
      and(
        eq(liveListLeads.sheetId, sheetId),
        eq(liveListLeads.personId, leads.personId),
        eq(liveListLeads.sourceRowId, leads.rowId),
      ),
    )
    .where(and(eq(leads.workspaceId, workspaceId), matchesRules(database, rules)))
    .orderBy(leads.personId, sql`${liveListLeads.rowId} nulls last`, leads.rowId)
    .as('matching');
  const chosen = database
    .select({ personId: matching.personId, rowId: matching.rowId })
    .from(matching)
    .orderBy(asc(matching.rowId))
    .limit(maximumListLeads)
    .as('chosen');
  return database
    .select({
      personId: sql<string>`${chosen.personId}`.as('wanted_person_id'),
      sourceRowId: sql<string>`${chosen.rowId}`.as('wanted_row_id'),
      leadId: sheetRows.leadId,
      values: buildValues(fieldKeys).as('wanted_values'),
      origins: buildOrigins(fieldKeys).as('wanted_origins'),
    })
    .from(chosen)
    .innerJoin(leads, eq(leads.rowId, chosen.rowId))
    .innerJoin(sheetRows, eq(sheetRows.id, chosen.rowId))
    .leftJoin(
      sheetColumns,
      and(
        eq(sheetColumns.sheetId, leads.sheetId),
        eq(sheetColumns.field, 'company_size'),
        isNull(sheetColumns.deletedAt),
      ),
    )
    .as('wanted');
}

export async function findLiveChanges(database: Reader, list: LiveList, fieldKeys: FieldKeys) {
  const wanted = selectWanted(database, list, fieldKeys);
  const members = database
    .select({
      personId: sql<string>`${liveListLeads.personId}`.as('member_person_id'),
      rowId: sql<string>`${liveListLeads.rowId}`.as('member_row_id'),
      sourceRowId: sql<string>`${liveListLeads.sourceRowId}`.as('member_source_row_id'),
    })
    .from(liveListLeads)
    .where(eq(liveListLeads.sheetId, list.sheetId))
    .as('members');
  const rows = alias(sheetRows, 'current_rows');
  const changes = await database
    .select({
      memberRowId: sql<string | null>`${members.rowId}`,
      personId: sql<string | null>`${wanted.personId}`,
      sourceRowId: sql<string | null>`${wanted.sourceRowId}`,
      leadId: sql<string | null>`${wanted.leadId}`,
      values: sql<Record<string, string> | null>`${wanted.values}`,
      origins: sql<Record<string, string> | null>`${wanted.origins}`,
    })
    .from(wanted)
    .fullJoin(members, eq(members.personId, wanted.personId))
    .leftJoin(rows, eq(rows.id, members.rowId))
    .where(
      or(
        isNull(members.personId),
        isNull(wanted.personId),
        sql`${members.sourceRowId} is distinct from ${wanted.sourceRowId}`,
        sql`${rows.values} is distinct from ${wanted.values}`,
        sql`${rows.origins} is distinct from ${wanted.origins}`,
      ),
    )
    .orderBy(asc(wanted.sourceRowId));
  return changes.map(({ memberRowId, personId, sourceRowId, leadId, values, origins }) => ({
    memberRowId,
    lead:
      personId === null || sourceRowId === null || leadId === null || values === null
        ? null
        : { personId, sourceRowId, leadId, values, origins: origins ?? {} },
  }));
}

export type LiveChange = Awaited<ReturnType<typeof findLiveChanges>>[number];
