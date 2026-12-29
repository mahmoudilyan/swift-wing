import { foldJobWords, readHtmlText } from '@swift-wing/shared';
import type { CareersJob } from '@swift-wing/shared';
import { isBoardJob, isJobBoard } from './job-boards.ts';
import { readAnchors } from './read-anchors.ts';
import type { Anchor } from './read-anchors.ts';

const careersNames: readonly string[] = [
  'career',
  'careers',
  'emplois',
  'empleo',
  'hiring',
  'jobs',
  'join us',
  'joinus',
  'karriere',
  'recruitment',
  'recrutement',
  'stellenangebote',
  'vacancies',
  'work with us',
  'التوظيف',
  'توظيف',
  'وظائف',
  'الوظائف',
];
const careersPhrases: readonly string[] = [
  ...careersNames,
  'فرص العمل',
  'فرص عمل',
  'انضم الينا',
  'انضم لفريقنا',
  'اعمل معنا',
  'join our team',
  'open positions',
  'open roles',
  'we are hiring',
  'we re hiring',
  'work at',
  'work for us',
];
const listNames: readonly string[] = [
  'job openings',
  'jobs',
  'open positions',
  'open roles',
  'openings',
  'opportunities',
  'positions',
  'vacancies',
  'وظائف',
  'الوظائف',
];
const jobNames: readonly string[] = ['job', 'jobs', 'opening', 'openings', 'position', 'positions'];
const notJobNames: readonly string[] = [
  'author',
  'benefits',
  'category',
  'culture',
  'department',
  'departments',
  'faq',
  'location',
  'locations',
  'page',
  'privacy',
  'search',
  'tag',
  'team',
  'teams',
  'values',
];
const notTitles = new Set(
  [
    ...careersPhrases,
    ...listNames,
    'all jobs',
    'apply',
    'apply here',
    'apply now',
    'apply online',
    'apply today',
    'back',
    'benefits',
    'culture',
    'details',
    'discover more',
    'faq',
    'find out more',
    'home',
    'job details',
    'learn more',
    'load more',
    'more',
    'more details',
    'more info',
    'next',
    'our culture',
    'our values',
    'previous',
    'read more',
    'see all jobs',
    'see details',
    'see more',
    'see open positions',
    'view',
    'view all',
    'view all jobs',
    'view all openings',
    'view details',
    'view job',
    'view jobs',
    'view more',
    'view open positions',
    'view openings',
    'view position',
    'view role',
    'التفاصيل',
    'المزيد',
    'اقرا المزيد',
    'اعرف المزيد',
    'تقدم الان',
    'تقدم للوظيفة',
    'قدم الان',
    'عرض التفاصيل',
    'عرض الوظيفة',
    'جميع الوظائف',
  ].map(foldJobWords),
);
const longestTitle = 150;
const mostJobs = 500;

function decodePart(part: string) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function readParts({ pathname }: URL) {
  return pathname
    .split('/')
    .filter((part) => part !== '')
    .map((part) => foldJobWords(decodePart(part).replace(/\.[a-z]{3,5}$/i, '')));
}

function isNamed(url: URL, names: readonly string[]) {
  const last = readParts(url).at(-1) ?? '';
  return names.map(foldJobWords).includes(last);
}

function isCareersText({ inner }: Anchor) {
  return careersPhrases.map(foldJobWords).includes(foldJobWords(readHtmlText(inner)));
}

export function isOwnSite({ host }: URL, domain: string) {
  const own = domain.replace(/^www\./, '');
  return host === own || host.endsWith(`.${own}`);
}

function chooseShortest(anchors: readonly Anchor[]) {
  const [first] = anchors.toSorted(
    (left, right) => left.url.pathname.length - right.url.pathname.length,
  );
  return first?.url.href;
}

function findBoardPage(anchors: readonly Anchor[]) {
  return chooseShortest(anchors.filter(({ url }) => isJobBoard(url) && !isBoardJob(url)));
}

function readOthers(html: string, base: string) {
  const { href } = new URL(base);
  return readAnchors(html, base).filter(({ url }) => url.href !== href);
}

export function findCareersPages(html: string, base: string, domain: string): string[] {
  const anchors = readOthers(html, base);
  const own = anchors.filter(({ url }) => isOwnSite(url, domain));
  const ownPage =
    chooseShortest(own.filter(({ url }) => isNamed(url, careersNames))) ??
    chooseShortest(own.filter(isCareersText));
  return [ownPage, findBoardPage(anchors)].filter((page) => page !== undefined);
}

export function findJobList(html: string, base: string, domain: string): string | undefined {
  const anchors = readOthers(html, base);
  const { pathname } = new URL(base);
  return (
    findBoardPage(anchors) ??
    chooseShortest(
      anchors.filter(
        ({ url }) => isOwnSite(url, domain) && url.pathname !== pathname && isNamed(url, listNames),
      ),
    )
  );
}

function isBelow(url: URL, page: URL) {
  const place = page.pathname.replace(/\/+$/, '');
  if (url.hostname !== page.hostname || !url.pathname.startsWith(`${place}/`)) {
    return false;
  }
  const parts = readParts(url);
  const deeper = parts.slice(readParts(page).length);
  const isNamedJob = place !== '' || (deeper.length > 1 && jobNames.includes(deeper[0] ?? ''));
  return deeper.length > 0 && isNamedJob && !deeper.some((part) => notJobNames.includes(part));
}

function isJob({ url }: Anchor, page: URL) {
  const isOnBoard = isJobBoard(url);
  const hasBoardNumber = /^\d+$/.test(url.searchParams.get('gh_jid') ?? '');
  return isOnBoard ? isBoardJob(url) : isBelow(url, page) || hasBoardNumber;
}

function readTitle({ inner }: Anchor) {
  const heading = /<h[1-6]\b[^<>]*>([\s\S]*?)<\/h[1-6]/i.exec(inner)?.[1];
  return (heading ?? inner)
    .replaceAll(/<\/span>\s*<span/gi, '\n<span')
    .replaceAll(/<\/?(?:article|br|dd|div|dt|h[1-6]|li|p|section|td|tr|ul)\b/gi, '\n$&')
    .split('\n')
    .map(readHtmlText)
    .find((line) => {
      const words = foldJobWords(line);
      return /\p{L}{2}/u.test(words) && line.length <= longestTitle && !notTitles.has(words);
    });
}

export function findJobs(html: string, base: string): CareersJob[] {
  const page = new URL(base);
  const jobs = new Map<string, CareersJob>();
  for (const anchor of readAnchors(html, base).filter((found) => isJob(found, page))) {
    const title = readTitle(anchor);
    const key = foldJobWords(title ?? '');
    if (title !== undefined && !jobs.has(key) && jobs.size < mostJobs) {
      jobs.set(key, { title, link: anchor.url.href });
    }
  }
  return [...jobs.values()];
}
