import {
  failPeopleSearch,
  findPeopleSearch,
  finishPeopleSearch,
  savePeopleCount,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { combinePeopleCounts, compilePeopleQuery } from '@swift-wing/enrichment';
import type { PeopleFilters } from '@swift-wing/enrichment';
import type { TregClient } from '@swift-wing/enrichment/treg';
import { chooseAdvice, createLeadKeyIndex, leadKeys, listRemovals } from '@swift-wing/shared';
import type { FoundPerson, RuleGroup } from '@swift-wing/shared';
import { ApplicationFailure } from '@temporalio/activity';
import { createLimit } from './create-limit.ts';
import { readSearchOutcome } from './read-search-outcome.ts';

type SearchContext = { database: Database; treg: TregClient; now: () => Date };

const mostCallsAtOnce = 10;
const longestDelayMs = 60_000;

function compile(rules: RuleGroup) {
  const query = compilePeopleQuery(rules);
  if (query.kind === 'refused') {
    throw ApplicationFailure.nonRetryable('The rules cannot be searched', 'RulesRefused');
  }
  return query;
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
      const query = compile(rules);
      const [pages, overlapCounts] = await Promise.all([
        Promise.all(query.branches.map((filters) => searchBranch(workspaceId, filters))),
        Promise.all(query.overlaps.map(({ filters }) => countBranch(workspaceId, filters))),
      ]);
      const matchCount = combinePeopleCounts(
        query,
        pages.map(({ total }) => total),
        overlapCounts,
      );
      await savePeopleCount(database, {
        searchId,
        matchCount,
        isExact: query.isExact,
        people: removeRepeated(pages.flatMap(({ people }) => people)),
      });
      return matchCount === 0 ? 'nobody' : 'done';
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
          const query = compilePeopleQuery(remaining);
          if (query.kind === 'refused') {
            return { kind, id, count: 0 };
          }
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
