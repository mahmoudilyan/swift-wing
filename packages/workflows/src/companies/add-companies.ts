import { leaveOutCompanies, saveCompanyPage, stopListBuild } from '@swift-wing/database';
import type { readListBuild } from '@swift-wing/database';
import {
  companyPageSize,
  describeCompanyFilters,
  listCompanyBranches,
} from '@swift-wing/enrichment';
import type { CompanyBranch, CompanyPage } from '@swift-wing/enrichment';
import type { CompanyQuery } from '@swift-wing/shared';
import type { BuildContext } from '../list-build-activities.ts';
import { readSearchOutcome } from '../read-search-outcome.ts';
import { checkCompanies } from './check-companies.ts';

type Build = NonNullable<Awaited<ReturnType<typeof readListBuild>>>;
type Search = { query: CompanyQuery; branch: CompanyBranch };

const longestDelayMs = 5 * 60_000;
const nothing: CompanyPage = { companies: [], total: 0, cursor: null, isLast: true };

async function findPage({ treg, now }: BuildContext, build: Build, search: Search) {
  const { id, workspaceId, branch, page, cursor, createdAt } = build;
  const scope = search.query.includeUnknownCountry ? 'with_unknown' : 'known';
  const outcome = await treg.searchCompanies({
    workspaceId,
    filters: describeCompanyFilters(search.query, search.branch, { scope, at: createdAt }),
    cursor,
    seenBefore: (page - 1) * companyPageSize,
    limit: companyPageSize,
    purpose: 'build',
    idempotencyKey: `${id}-${String(branch)}-${String(page)}`,
  });
  const found = readSearchOutcome(outcome, { now: now(), longestDelayMs });
  return { found, costMicros: 'charge' in outcome ? outcome.charge.micros : 0 };
}

export async function addCompanies(
  context: BuildContext,
  build: Build,
  onProgress: () => void,
): Promise<Awaited<ReturnType<typeof saveCompanyPage>>> {
  const { database, checkSite, now } = context;
  const { id: buildId, query, branch: branchIndex, page, requestedCount, addedCount } = build;
  if (query === null) {
    return stopListBuild(database, buildId);
  }
  const branches = listCompanyBranches(query);
  const branch = branches[branchIndex];
  const { found, costMicros } =
    branch === undefined
      ? { found: nothing, costMicros: 0 }
      : await findPage(context, build, { query, branch });
  onProgress();
  const fresh = await leaveOutCompanies(database, build, found.companies);
  const { companies, counts } = await checkCompanies({ checkSite, now, onProgress }, fresh, {
    query,
    searched: branch?.technologies ?? [],
    wantedCount: requestedCount - addedCount,
  });
  return saveCompanyPage(database, {
    buildId,
    branch: branchIndex,
    page,
    branchCount: branches.length,
    companies,
    counts: {
      checkedCount: counts.checked,
      goneCount: counts.gone,
      outsideCount: counts.outside,
      unfitCount: counts.unfit,
      knownCount: found.companies.length - fresh.length,
    },
    cursor: found.cursor,
    costMicros,
    isLast: found.isLast,
  });
}
