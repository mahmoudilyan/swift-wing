import {
  listCompanyBranches,
  readCompanyPagePrice,
  readCompanyPageSize,
} from '@swift-wing/enrichment';
import type { CompanyQuery } from '@swift-wing/shared';
import type { CompanySource } from '../schema/list-build.ts';
import type { Build } from './list-builds.ts';

const readForEachAsked = 5;
const readForEachAdded = 5;
const alwaysReadCompanies = 1000;
const fullPage = 100;

type ReadPages = Pick<Build, 'addedCount' | 'knownCount' | 'requestedCount' | 'sources'>;

export function createSources(query: CompanyQuery, requestedCount: number): CompanySource[] {
  const branches = listCompanyBranches(query);
  const pageSize = readCompanyPageSize(requestedCount, branches.length);
  return branches.map(() => ({ page: 1, pageSize, cursor: null, isDone: false }));
}

export function findNextSource(sources: readonly CompanySource[]) {
  const [next] = sources
    .map((source, branch) => ({ ...source, branch }))
    .filter(({ isDone }) => !isDone)
    .toSorted((first, second) => first.page - second.page);
  return next;
}

export function readSearchBudgetMicros({
  addedCount,
  knownCount,
  requestedCount,
}: Pick<Build, 'addedCount' | 'knownCount' | 'requestedCount'>) {
  const wanted = requestedCount * readForEachAsked;
  const worthwhile = addedCount * readForEachAdded + knownCount;
  const readable = alwaysReadCompanies + Math.min(wanted, worthwhile);
  return (readable * readCompanyPagePrice(fullPage)) / fullPage;
}

function hasReadEnough(build: ReadPages) {
  const micros = build.sources.reduce(
    (sum, { page, pageSize }) => sum + (page - 1) * readCompanyPagePrice(pageSize),
    0,
  );
  return micros >= readSearchBudgetMicros(build);
}

export function hasMorePages(build: ReadPages) {
  return findNextSource(build.sources) !== undefined && !hasReadEnough(build);
}

export function endsEarly(build: ReadPages) {
  const isShort = build.addedCount < build.requestedCount;
  return isShort && findNextSource(build.sources) !== undefined && hasReadEnough(build);
}
