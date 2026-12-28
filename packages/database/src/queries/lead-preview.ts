import { chooseAdvice, findLeadName, listRemovals } from '@swift-wing/shared';
import type { LeadPreview, RuleGroup, SearchAdvice } from '@swift-wing/shared';
import { and, asc, countDistinct, eq } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { leads } from '../schema/index.ts';
import { matchesRules } from './lead-rules.ts';

const shownPeople = 10;

export async function countLeadPeople(database: Pick<Database, 'select'>, workspaceId: string) {
  const [found] = await database
    .select({ people: countDistinct(leads.personId), lists: countDistinct(leads.sheetId) })
    .from(leads)
    .where(eq(leads.workspaceId, workspaceId));
  return { peopleCount: found?.people ?? 0, listCount: found?.lists ?? 0 };
}

export async function countLeadCompanies(database: Pick<Database, 'select'>, workspaceId: string) {
  const [found] = await database
    .select({ total: countDistinct(leads.companyDomain) })
    .from(leads)
    .where(eq(leads.workspaceId, workspaceId));
  return found?.total ?? 0;
}

type RulesRequest = { workspaceId: string; rules: RuleGroup };

function selectMatching(database: Database, { workspaceId, rules }: RulesRequest) {
  return and(eq(leads.workspaceId, workspaceId), matchesRules(database, rules));
}

async function countMatching(database: Database, request: RulesRequest) {
  const [found] = await database
    .select({ total: countDistinct(leads.personId) })
    .from(leads)
    .where(selectMatching(database, request));
  return found?.total ?? 0;
}

async function findFirstPeople(database: Database, request: RulesRequest) {
  const oldest = database
    .selectDistinctOn([leads.personId], {
      rowId: leads.rowId,
      name: leads.name,
      jobTitle: leads.jobTitle,
      company: leads.company,
      companyDomain: leads.companyDomain,
    })
    .from(leads)
    .where(selectMatching(database, request))
    .orderBy(leads.personId, leads.rowId)
    .as('oldest');
  const found = await database.select().from(oldest).orderBy(asc(oldest.rowId)).limit(shownPeople);
  return found.map(({ name, jobTitle, company, companyDomain }) => ({
    name: findLeadName({ name, company, company_domain: companyDomain }),
    jobTitle: jobTitle ?? '',
    company: company ?? companyDomain ?? '',
  }));
}

async function findAdvice(
  database: Database,
  { workspaceId, rules }: RulesRequest,
): Promise<SearchAdvice> {
  const counted = await Promise.all(
    listRemovals(rules).map(async ({ rules: remaining, ...removal }) => ({
      ...removal,
      count: await countMatching(database, { workspaceId, rules: remaining }),
    })),
  );
  return chooseAdvice(rules, counted);
}

export async function previewLeads(
  database: Database,
  request: RulesRequest,
): Promise<LeadPreview> {
  const [{ peopleCount }, matchCount, people] = await Promise.all([
    countLeadPeople(database, request.workspaceId),
    countMatching(database, request),
    findFirstPeople(database, request),
  ]);
  return {
    totalCount: peopleCount,
    matchCount,
    isExact: true,
    people,
    advice: matchCount === 0 ? await findAdvice(database, request) : null,
  };
}
