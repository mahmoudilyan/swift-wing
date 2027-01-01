import {
  indexWorkspaceChanges,
  readListBuild,
  savePeoplePage,
  saveToolCompanies,
  stopListBuild,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import {
  findOnlyCountry,
  narrowToCompanies,
  planPeople,
  readToolPageSize,
} from '@swift-wing/enrichment';
import type { PeopleFilters, PeoplePlan, PeopleQuery } from '@swift-wing/enrichment';
import type { TregClient } from '@swift-wing/enrichment/treg';
import type { CheckSite } from '@swift-wing/shared';
import { heartbeat } from '@temporalio/activity';
import type { SignalWithStart } from './client/create-signaler.ts';
import { signalLeadIndex } from './client/list-signals.ts';
import { addCompanies } from './companies/add-companies.ts';
import { readSearchOutcome } from './read-search-outcome.ts';
import { findToolSlugs } from './tools/count-tool-companies.ts';

type ToolPlan = Extract<PeoplePlan, { kind: 'through_companies' }>;

export type BuildContext = {
  checkSite: CheckSite;
  database: Database;
  treg: TregClient;
  now: () => Date;
  signalWithStart: SignalWithStart;
};

type PeopleStep = { filters: PeopleFilters | undefined; branchCount: number };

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

  async function findCompanies(build: Build, { question }: ToolPlan, companyLimit: number) {
    const { companyPages, id, workspaceId } = build;
    const { tools: names, ...place } = question;
    const slugs = await findToolSlugs(context, { names, workspaceId });
    const page = companyPages.length;
    if (slugs.length === 0) {
      return { buildId: id, index: page, domains: [], isLast: true, costMicros: 0 };
    }
    const outcome = await treg.searchToolCompanies({
      workspaceId,
      query: { ...place, slugs },
      limit: readToolPageSize(companyLimit),
      page,
      purpose: 'build',
      idempotencyKey: `${id}-companies-${String(page)}`,
    });
    const { domains, isLast } = readSearchOutcome(outcome, { now: now(), longestDelayMs });
    const costMicros = 'charge' in outcome ? outcome.charge.micros : 0;
    return { buildId: id, index: page, domains, isLast, costMicros };
  }

  async function addThroughCompanies(build: Build, planned: ToolPlan) {
    const { branch, companyLimit, companyPages, hasAllCompanies } = build;
    const { branches } = planned.query;
    if (companyLimit === null) {
      return stopListBuild(database, build.id);
    }
    if (branches.length === 0) {
      return addPeoplePage(build, { filters: undefined, branchCount: 0 });
    }
    const companies = companyPages[Math.floor(branch / branches.length)];
    if (companies === undefined) {
      return saveToolCompanies(database, await findCompanies(build, planned, companyLimit));
    }
    return addPeoplePage(build, {
      filters: narrowToCompanies(branches[branch % branches.length] ?? {}, companies),
      branchCount: hasAllCompanies ? companyPages.length * branches.length : Infinity,
    });
  }

  async function addPeople(build: Build) {
    const planned = build.rules === null ? undefined : planPeople(build.rules);
    if (planned === undefined || planned.kind === 'refused') {
      return stopListBuild(database, build.id);
    }
    return planned.kind === 'through_companies'
      ? addThroughCompanies(build, planned)
      : addPeoplePage(build, describeStep(build, planned.query));
  }

  function describeStep({ branch }: Build, { branches }: PeopleQuery): PeopleStep {
    return { filters: branches[branch], branchCount: branches.length };
  }

  async function addPeoplePage(build: Build, { branchCount, filters }: PeopleStep) {
    const { id: buildId, branch, page } = build;
    const { people, isLast } = await findPeople(build, filters);
    heartbeat();
    return savePeoplePage(database, {
      buildId,
      branch,
      page,
      branchCount,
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
