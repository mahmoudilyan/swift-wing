import {
  indexWorkspaceChanges,
  readListBuild,
  savePeoplePage,
  stopListBuild,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { compilePeopleQuery, findOnlyCountry } from '@swift-wing/enrichment';
import type { PeopleFilters } from '@swift-wing/enrichment';
import type { TregClient } from '@swift-wing/enrichment/treg';
import type { CheckSite } from '@swift-wing/shared';
import { heartbeat } from '@temporalio/activity';
import type { SignalWithStart } from './client/create-signaler.ts';
import { signalLeadIndex } from './client/list-signals.ts';
import { addCompanies } from './companies/add-companies.ts';
import { readSearchOutcome } from './read-search-outcome.ts';

export type BuildContext = {
  checkSite: CheckSite;
  database: Database;
  treg: TregClient;
  now: () => Date;
  signalWithStart: SignalWithStart;
};

const longestDelayMs = 5 * 60_000;
const longestSleepMs = 10 * 60_000;
const emptyPage = { people: [], isLast: true };

export function createListBuildActivities(context: BuildContext) {
  const { database, treg, now, signalWithStart } = context;
  type Build = NonNullable<Awaited<ReturnType<typeof readListBuild>>>;

  async function findPeople(build: Build, filters: PeopleFilters | undefined) {
    if (filters === undefined) {
      return emptyPage;
    }
    const { id, workspaceId, branch, page } = build;
    const outcome = await treg.searchPeople({
      workspaceId,
      filters,
      page,
      purpose: 'build',
      idempotencyKey: `${id}-${String(branch)}-${String(page)}`,
    });
    return readSearchOutcome(outcome, { now: now(), longestDelayMs });
  }

  async function addPeople(build: Build) {
    const { id: buildId, branch, page, rules } = build;
    const query = rules === null ? undefined : compilePeopleQuery(rules);
    if (query === undefined || query.kind === 'refused') {
      return stopListBuild(database, buildId);
    }
    const filters = query.branches[branch];
    const { people, isLast } = await findPeople(build, filters);
    heartbeat();
    return savePeoplePage(database, {
      buildId,
      branch,
      page,
      branchCount: query.branches.length,
      people,
      country: filters === undefined ? null : findOnlyCountry(filters),
      isLast,
    });
  }

  async function addNextPage(build: Build) {
    const onProgress = () => {
      heartbeat();
    };
    if (build.pagesRead === 0) {
      await indexWorkspaceChanges(database, { workspaceId: build.workspaceId, onProgress });
    }
    return build.kind === 'companies'
      ? addCompanies(context, build, onProgress)
      : { status: await addPeople(build), waitMs: 0 };
  }

  return {
    async addPeoplePage(buildId: string): Promise<{ isDone: boolean; waitMs?: number }> {
      const build = await readListBuild(database, buildId);
      if (build?.status !== 'running') {
        return { isDone: true };
      }
      const { status, waitMs } = build.isListDeleted
        ? { status: await stopListBuild(database, buildId), waitMs: 0 }
        : await addNextPage(build);
      await signalLeadIndex(signalWithStart);
      const isDone = status !== 'running';
      return isDone || waitMs === 0
        ? { isDone }
        : { isDone, waitMs: Math.min(waitMs, longestSleepMs) };
    },
    async stopBuild(buildId: string): Promise<void> {
      await stopListBuild(database, buildId);
    },
  };
}

export type ListBuildActivities = ReturnType<typeof createListBuildActivities>;
