import {
  findNextSource,
  hasMorePages,
  leaveOutCompanies,
  readListBuild,
  saveCheckedCompanies,
  saveFoundCompanies,
  stopListBuild,
} from '@swift-wing/database';
import type { Build, BuildStatus } from '@swift-wing/database';
import { describeCompanyFilters, listCompanyBranches } from '@swift-wing/enrichment';
import type { CompanyBranch } from '@swift-wing/enrichment';
import type { CompanyQuery } from '@swift-wing/shared';
import { activityInfo, ApplicationFailure } from '@temporalio/activity';
import type { BuildContext } from '../list-build-activities.ts';
import { readSearchOutcome } from '../read-search-outcome.ts';
import { checkCompanies, isSharedNetwork } from './check-companies.ts';
import type { CompanyLeft } from './check-companies.ts';
import { canBeCompany, findSourceCountry, isOutside } from './judge-company.ts';

type Step = { status: BuildStatus | undefined; waitMs: number };
type Search = {
  query: CompanyQuery;
  tools: CompanyBranch;
  source: NonNullable<ReturnType<typeof findNextSource>>;
};

const longestDelayMs = 5 * 60_000;
const mostRepeats = 10;
const mostWaiting = 50;
const mostPending = 300;

type PageOutcome = Awaited<ReturnType<BuildContext['treg']['searchCompanies']>>;

function isUnpaidError(outcome: PageOutcome) {
  return (
    outcome.kind === 'failed_final' &&
    outcome.reason === 'answer_unreadable' &&
    outcome.charge.micros === 0
  );
}

async function askForPage({ treg }: BuildContext, build: Build, search: Search) {
  const { id, workspaceId, createdAt } = build;
  const { branch, page, pageSize, cursor } = search.source;
  const scope = search.query.includeUnknownCountry ? 'with_unknown' : 'known';
  const ask = (repeat: number) =>
    treg.searchCompanies({
      workspaceId,
      filters: describeCompanyFilters(search.query, search.tools, { scope, at: createdAt }),
      cursor,
      seenBefore: (page - 1) * pageSize,
      limit: pageSize,
      purpose: 'build',
      idempotencyKey: `${id}-${String(branch)}-${String(page)}${repeat === 0 ? '' : `-${String(repeat)}`}`,
    });
  const { attempt } = activityInfo();
  let outcome = await ask(0);
  for (let repeat = 1; repeat < attempt && isUnpaidError(outcome); repeat += 1) {
    outcome = await ask(repeat);
  }
  if (attempt >= mostRepeats && isUnpaidError(outcome)) {
    throw ApplicationFailure.nonRetryable('The source answers only with errors', 'SearchFailed');
  }
  return outcome;
}

async function findPage(context: BuildContext, build: Build, search: Search) {
  const outcome = await askForPage(context, build, search);
  const found = readSearchOutcome(outcome, { now: context.now(), longestDelayMs });
  return { found, costMicros: 'charge' in outcome ? outcome.charge.micros : 0 };
}

async function readMore(context: BuildContext, build: Build, query: CompanyQuery) {
  const source = findNextSource(build.sources);
  const tools = listCompanyBranches(query)[source?.branch ?? -1];
  if (source === undefined || tools === undefined) {
    return;
  }
  const { found, costMicros } = await findPage(context, build, { query, source, tools });
  const { cursor, isLast } = found;
  const reachable = found.companies.filter(canBeCompany);
  const inside = reachable.filter((source) => !isOutside(findSourceCountry(source), query));
  const companies = await leaveOutCompanies(context.database, build, inside);
  await saveFoundCompanies(context.database, {
    ...{ buildId: build.id, branch: source.branch, page: source.page },
    ...{ companies, cursor, costMicros, isLast },
    outsideCount: reachable.length - inside.length,
    knownCount: inside.length - companies.length,
  });
}

function needsMore(build: Parameters<typeof hasMorePages>[0] & Pick<Build, 'pending'>) {
  const { addedCount, pending, requestedCount } = build;
  const isHeld = ({ network }: Build['pending'][number]) =>
    network === null || isSharedNetwork(network, pending);
  const mostHeld = Math.min(mostWaiting, requestedCount - addedCount);
  return (
    hasMorePages(build) && pending.length < mostPending && pending.filter(isHeld).length < mostHeld
  );
}

function describeWaiting(left: readonly CompanyLeft[]) {
  const waits = left.flatMap(({ wait }) => (wait?.isPaused === true ? [wait] : []));
  if (waits.length === 0 || waits.length < left.length) {
    return null;
  }
  const countOn = (network: string) => waits.filter((wait) => wait.network === network).length;
  const [first] = waits.toSorted(
    (one, other) => countOn(other.network) - countOn(one.network) || one.waitMs - other.waitMs,
  );
  return first === undefined
    ? null
    : {
        network: first.network,
        shownMs: first.waitMs,
      };
}

function readSoonestMs(left: readonly CompanyLeft[]) {
  return left.length === 0 ? 0 : Math.min(...left.map(({ wait }) => wait?.waitMs ?? 0));
}

export async function addCompanies(
  context: BuildContext,
  started: Build,
  onProgress: () => void,
): Promise<Step> {
  const { checkSite, database, now } = context;
  const { id: buildId, query } = started;
  if (query === null) {
    return { status: await stopListBuild(database, buildId), waitMs: 0 };
  }
  if (needsMore(started)) {
    await readMore(context, started, query);
    onProgress();
  }
  const build = await readListBuild(database, buildId);
  if (build?.status !== 'running') {
    return { status: build?.status, waitMs: 0 };
  }
  const { left, results, usableCount } = await checkCompanies(
    { checkSite, onProgress },
    { build, query },
  );
  const next = { ...build, addedCount: build.addedCount + usableCount, pending: left };
  const readsMore = needsMore(next);
  const waiting = readsMore ? null : describeWaiting(left);
  const at = now();
  const status = await saveCheckedCompanies(database, {
    ...{ buildId, at, results },
    left: left.map(({ company: { domain }, network, refusals }) => ({
      ...{ domain, network, refusals },
    })),
    waiting:
      waiting === null
        ? null
        : { network: waiting.network, until: new Date(at.getTime() + waiting.shownMs) },
  });
  return { status, waitMs: readsMore ? 0 : readSoonestMs(left) };
}
