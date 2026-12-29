import { listCompanyBranches } from '@swift-wing/enrichment';
import type { Build } from './list-builds.ts';

const pageSize = 100;
const readForEachAsked = 5;
const readForEachAdded = 5;
const alwaysReadPages = 10;

type ReadPages = Pick<
  Build,
  'addedCount' | 'branch' | 'knownCount' | 'pagesRead' | 'query' | 'requestedCount'
>;

export function countReadablePages({
  addedCount,
  knownCount,
  requestedCount,
}: Pick<Build, 'addedCount' | 'knownCount' | 'requestedCount'>) {
  const wanted = requestedCount * readForEachAsked;
  const worthwhile = addedCount * readForEachAdded + knownCount;
  return alwaysReadPages + Math.ceil(Math.min(wanted, worthwhile) / pageSize);
}

function hasMoreToRead({ branch, query }: Pick<Build, 'branch' | 'query'>) {
  return query !== null && branch < listCompanyBranches(query).length;
}

export function hasMorePages(build: ReadPages) {
  return hasMoreToRead(build) && build.pagesRead < countReadablePages(build);
}

export function endsEarly(build: ReadPages) {
  const isShort = build.addedCount < build.requestedCount;
  return isShort && hasMoreToRead(build) && build.pagesRead >= countReadablePages(build);
}
