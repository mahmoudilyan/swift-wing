import type { CareersAnswer, CareersPlace, ReadCareers } from '@swift-wing/shared';
import { readRetryAfter } from './asks-to-slow-down.ts';
import type { Page } from './fetch-page.ts';
import { findCareersPages, findJobList, findJobs, isOwnSite } from './find-jobs.ts';
import { isJobBoard } from './job-boards.ts';
import { isChallenge, isParked } from './judge-page.ts';
import { openTurns } from './open-turns.ts';
import { createVisitor } from './visit-page.ts';
import type { SiteOptions, Visit } from './visit-page.ts';

type Visitor = ReturnType<typeof createVisitor> & { mayGoOn: () => boolean };

const defaultTimeoutMs = 20_000;
const goneStatuses: readonly number[] = [404, 410];

function isGood(page: Page) {
  return page.status >= 200 && page.status < 300 && !isChallenge(page) && !isParked(page);
}

function isGone(answer: Visit) {
  return answer.kind === 'page' && goneStatuses.includes(answer.status);
}

function hasJobs(answer: CareersAnswer) {
  return answer.state === 'read' && answer.jobs.length > 0;
}

async function readJobs({ visit }: Visitor, page: Page, domain: string) {
  const jobs = findJobs(page.text, page.url);
  const list = jobs.length === 0 ? findJobList(page.text, page.url, domain) : undefined;
  const listed = list === undefined ? undefined : await visit(list);
  return listed?.kind === 'page' && isGood(listed)
    ? { url: listed.url, jobs: findJobs(listed.text, listed.url) }
    : { url: page.url, jobs };
}

async function readPage(visitor: Visitor, domain: string, url: string): Promise<CareersAnswer> {
  const page = await visitor.visit(url);
  if (page.kind !== 'page' || !isGood(page)) {
    return { state: isGone(page) ? 'no_page' : 'unreadable' };
  }
  const place = new URL(page.url);
  if (!isOwnSite(place, domain) && !isJobBoard(place)) {
    return { state: 'unreadable' };
  }
  return { state: 'read', ...(await readJobs(visitor, page, domain)) };
}

async function lookForPage(visitor: Visitor, domain: string): Promise<CareersAnswer> {
  const home = await visitor.open(domain);
  if (home.kind !== 'page' || !isGood(home)) {
    return { state: 'unreadable' };
  }
  let best: CareersAnswer = { state: 'no_page' };
  for (const url of findCareersPages(home.text, home.url, domain)) {
    const answer = await readPage(visitor, domain, url);
    if (hasJobs(answer) || !visitor.mayGoOn()) {
      return answer;
    }
    best = best.state === 'read' && answer.state !== 'read' ? best : answer;
  }
  return best;
}

async function read(visitor: Visitor, { domain, url }: CareersPlace): Promise<CareersAnswer> {
  const known = url === null ? undefined : await readPage(visitor, domain, url);
  return known === undefined || known.state === 'no_page' ? lookForPage(visitor, domain) : known;
}

export function createCareersReader({
  now,
  pace,
  timeoutMs = defaultTimeoutMs,
  ...options
}: SiteOptions): ReadCareers {
  return async (place) => {
    const turns = openTurns(pace, timeoutMs);
    const { open, visit } = createVisitor(options, turns);
    const answers: Visit[] = [];
    const note = (answer: Visit) => {
      answers.push(answer);
      return answer;
    };
    const visitor: Visitor = {
      open: async (domain) => note(await open(domain)),
      visit: async (url) => note(await visit(url)),
      mayGoOn: () => !answers.some(({ kind }) => kind === 'slow_down' || kind === 'kept_out'),
    };
    try {
      const answer = await read(visitor, place);
      const refusal = answers.find(({ kind }) => kind === 'slow_down');
      if (refusal?.kind === 'slow_down') {
        await turns.notePause(readRetryAfter(refusal.page, now()));
      } else if (answers.some(({ kind }) => kind === 'page' || kind === 'forbidden')) {
        await turns.noteAnswer();
      }
      const wait = turns.readWait();
      return wait === undefined ? answer : { state: 'waiting', waitMs: wait.waitMs };
    } finally {
      turns.close();
    }
  };
}
