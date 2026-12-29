import type { CareersAnswer, CareersPlace, ReadCareers } from '@swift-wing/shared';
import { readRetryAfter } from './asks-to-slow-down.ts';
import type { Page } from './fetch-page.ts';
import { findCareersPage, findJobList, findJobs, isOwnSite } from './find-jobs.ts';
import { isJobBoard } from './job-boards.ts';
import { isChallenge, isParked } from './judge-page.ts';
import { openTurns } from './open-turns.ts';
import { createVisitor } from './visit-page.ts';
import type { SiteOptions, Visit } from './visit-page.ts';

type Visitor = ReturnType<typeof createVisitor>;
type Note = (answer: Visit) => Visit;
type Failure = Exclude<CareersAnswer, { state: 'read' }>;

const defaultTimeoutMs = 20_000;
const goneStatuses: readonly number[] = [404, 410];

function isGood(page: Page) {
  return page.status >= 200 && page.status < 300 && !isChallenge(page) && !isParked(page);
}

function isGone(answer: Visit) {
  return answer.kind === 'page' && goneStatuses.includes(answer.status);
}

export function createCareersReader({
  now,
  pace,
  timeoutMs = defaultTimeoutMs,
  ...options
}: SiteOptions): ReadCareers {
  async function readJobs({ visit }: Visitor, page: Page, domain: string, note: Note) {
    const jobs = findJobs(page.text, page.url);
    const list = jobs.length === 0 ? findJobList(page.text, page.url, domain) : undefined;
    const listed = list === undefined ? undefined : note(await visit(list));
    return listed?.kind === 'page' && isGood(listed)
      ? { url: listed.url, jobs: findJobs(listed.text, listed.url) }
      : { url: page.url, jobs };
  }

  async function readPage(
    visitor: Visitor,
    { domain, url }: { domain: string; url: string },
    note: Note,
  ): Promise<CareersAnswer> {
    const page = note(await visitor.visit(url));
    if (page.kind !== 'page' || !isGood(page)) {
      return { state: isGone(page) ? 'no_page' : 'unreadable' };
    }
    const place = new URL(page.url);
    if (!isOwnSite(place, domain) && !isJobBoard(place)) {
      return { state: 'unreadable' };
    }
    return { state: 'read', ...(await readJobs(visitor, page, domain, note)) };
  }

  async function findPage(
    { open }: Visitor,
    domain: string,
    note: Note,
  ): Promise<string | Failure> {
    const home = note(await open(domain));
    if (home.kind !== 'page' || !isGood(home)) {
      return { state: 'unreadable' };
    }
    return findCareersPage(home.text, home.url, domain) ?? { state: 'no_page' };
  }

  async function read(
    visitor: Visitor,
    { domain, url }: CareersPlace,
    note: Note,
  ): Promise<CareersAnswer> {
    if (url !== null) {
      const known = await readPage(visitor, { domain, url }, note);
      if (known.state !== 'no_page') {
        return known;
      }
    }
    const found = await findPage(visitor, domain, note);
    return typeof found === 'string' ? readPage(visitor, { domain, url: found }, note) : found;
  }

  return async (place) => {
    const turns = openTurns(pace, timeoutMs);
    const answers: Visit[] = [];
    const note = (answer: Visit) => {
      answers.push(answer);
      return answer;
    };
    try {
      const answer = await read(createVisitor(options, turns), place, note);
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
