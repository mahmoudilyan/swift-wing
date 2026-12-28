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
import { heartbeat } from '@temporalio/activity';
import type { SignalWithStart } from './client/create-signaler.ts';
import { signalLeadIndex } from './client/list-signals.ts';
import { readSearchOutcome } from './read-search-outcome.ts';

type BuildContext = {
  database: Database;
  treg: TregClient;
  now: () => Date;
  signalWithStart: SignalWithStart;
};

const longestDelayMs = 5 * 60_000;
const emptyPage = { people: [], isLast: true };

export function createListBuildActivities({ database, treg, now, signalWithStart }: BuildContext) {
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

  async function addNextPage(build: Build) {
    const { id: buildId, workspaceId, branch, page, rules } = build;
    const query = rules === null ? undefined : compilePeopleQuery(rules);
    if (query === undefined || query.kind === 'refused') {
      return stopListBuild(database, buildId);
    }
    if (build.pagesRead === 0) {
      await indexWorkspaceChanges(database, {
        workspaceId,
        onProgress: () => {
          heartbeat();
        },
      });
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

  return {
    async addPeoplePage(buildId: string): Promise<{ isDone: boolean }> {
      const build = await readListBuild(database, buildId);
      if (build?.status !== 'running') {
        return { isDone: true };
      }
      const status = build.isListDeleted
        ? await stopListBuild(database, buildId)
        : await addNextPage(build);
      await signalLeadIndex(signalWithStart);
      return { isDone: status !== 'running' };
    },
    async stopBuild(buildId: string): Promise<void> {
      await stopListBuild(database, buildId);
    },
  };
}

export type ListBuildActivities = ReturnType<typeof createListBuildActivities>;
