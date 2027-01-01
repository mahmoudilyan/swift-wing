import {
  failPeopleSearch,
  findPeopleSearch,
  finishPeopleSearch,
  savePeopleCount,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { combinePeopleCounts, narrowToCompanies, planPeople } from '@swift-wing/enrichment';
import type { PeopleFilters, PeoplePlan, PeopleQuery } from '@swift-wing/enrichment';
import type { TregClient } from '@swift-wing/enrichment/treg';
import { chooseAdvice, createLeadKeyIndex, leadKeys, listRemovals } from '@swift-wing/shared';
import type { FoundPerson, RuleGroup } from '@swift-wing/shared';
import { ApplicationFailure } from '@temporalio/activity';
import { createLimit } from './create-limit.ts';
import { readSearchOutcome } from './read-search-outcome.ts';
import { countToolCompanies } from './tools/count-tool-companies.ts';

type Asker = { workspaceId: string; searchId: string };
type ToolPlan = Extract<PeoplePlan, { kind: 'through_companies' }>;
type SearchContext = { database: Database; treg: TregClient; now: () => Date };

const mostCallsAtOnce = 10;
const longestDelayMs = 60_000;

function plan(rules: RuleGroup) {
  const planned = planPeople(rules);
  if (planned.kind === 'refused') {
    throw ApplicationFailure.nonRetryable('The rules cannot be searched', 'RulesRefused');
  }
  return planned;
}

function removeRepeated(people: readonly FoundPerson[]) {
  const known = createLeadKeyIndex<number>();
  return people.filter(({ name, company, linkedinUrl }, index) => {
    const keys = leadKeys({ name, company, linkedin_url: linkedinUrl });
    const isNew = known.find(keys) === undefined;
    known.add(index, keys);
    return isNew;
  });
}

export function createPeopleSearchActivities({ database, treg, now }: SearchContext) {
  async function searchBranch(workspaceId: string, filters: PeopleFilters) {
    const request = { workspaceId, filters, page: 1, purpose: 'preview' as const };
    return readSearchOutcome(await treg.searchPeople(request), { now: now(), longestDelayMs });
  }

  async function countBranch(workspaceId: string, filters: PeopleFilters) {
    const outcome = await treg.countPeople({ workspaceId, filters });
    return readSearchOutcome(outcome, { now: now(), longestDelayMs });
  }

  async function countDirectly(workspaceId: string, query: PeopleQuery) {
    const [pages, overlapCounts] = await Promise.all([
      Promise.all(query.branches.map((filters) => searchBranch(workspaceId, filters))),
      Promise.all(query.overlaps.map(({ filters }) => countBranch(workspaceId, filters))),
    ]);
    const totals = pages.map(({ total }) => total);
    return {
      matchCount: combinePeopleCounts(query, totals, overlapCounts),
      companyCount: null,
      isExact: query.isExact,
      people: removeRepeated(pages.flatMap(({ people }) => people)),
    };
  }

  async function countThroughCompanies(asker: Asker, { query, question }: ToolPlan) {
    if (query.branches.length === 0) {
      return { matchCount: 0, companyCount: 0, isExact: true, people: [] };
    }
    const context = { database, treg, now };
    const { domains, total } = await countToolCompanies(context, question, asker);
    const pages = await Promise.all(
      query.branches
        .flatMap((filters) => narrowToCompanies(filters, domains) ?? [])
        .map((filters) => searchBranch(asker.workspaceId, filters)),
    );
    const people = removeRepeated(pages.flatMap((page) => page.people));
    return { matchCount: total, companyCount: total, isExact: true, people };
  }

  async function findOpenSearch(searchId: string) {
    const search = await findPeopleSearch(database, searchId);
    return search?.status === 'counting' ? search : undefined;
  }

  return {
    async countPeople(searchId: string): Promise<'done' | 'nobody'> {
      const search = await findOpenSearch(searchId);
      if (search === undefined) {
        return 'done';
      }
      const { workspaceId, rules } = search;
      const planned = plan(rules);
      const found =
        planned.kind === 'people'
          ? await countDirectly(workspaceId, planned.query)
          : await countThroughCompanies({ workspaceId, searchId }, planned);
      await savePeopleCount(database, { ...found, searchId });
      return found.matchCount === 0 ? 'nobody' : 'done';
    },
    async findGuiltyRule(searchId: string): Promise<void> {
      const search = await findOpenSearch(searchId);
      if (search === undefined) {
        return;
      }
      const { workspaceId, rules } = search;
      const limit = createLimit(mostCallsAtOnce);
      const countAll = (allFilters: readonly PeopleFilters[]) =>
        Promise.all(allFilters.map((filters) => limit(() => countBranch(workspaceId, filters))));
      const counted = await Promise.all(
        listRemovals(rules).map(async ({ kind, id, rules: remaining }) => {
          const planned = planPeople(remaining);
          if (planned.kind !== 'people') {
            return { kind, id, count: 0 };
          }
          const { query } = planned;
          const [branchCounts, overlapCounts] = await Promise.all([
            countAll(query.branches),
            countAll(query.overlaps.map(({ filters }) => filters)),
          ]);
          return { kind, id, count: combinePeopleCounts(query, branchCounts, overlapCounts) };
        }),
      );
      await finishPeopleSearch(database, { searchId, advice: chooseAdvice(rules, counted) });
    },
    finishSearch: (searchId: string) => finishPeopleSearch(database, { searchId, advice: null }),
    failSearch: (searchId: string) => failPeopleSearch(database, searchId),
  };
}

export type PeopleSearchActivities = ReturnType<typeof createPeopleSearchActivities>;
