import type { SitePace } from '@swift-wing/shared';
import type { FindAddresses } from '../safe-address.ts';
import { asksToSlowDown, guardsItself, readRetryAfter } from './asks-to-slow-down.ts';
import { fetchUnlessRefused } from './fetch-page.ts';
import type { Page, PageAnswer } from './fetch-page.ts';
import type { Turns } from './open-turns.ts';
import { allowsPath } from './read-robots.ts';

export type VisitOptions = {
  userAgent: string;
  allowsPrivate?: boolean;
  findAddresses?: FindAddresses;
};
export type SiteOptions = VisitOptions & {
  now: () => Date;
  pace?: SitePace;
  timeoutMs?: number;
};
export type Visit = { kind: 'forbidden' } | { kind: 'slow_down'; page: Page } | PageAnswer;

type Refusal = Exclude<Visit, Page> | undefined;

const robotsPath = '/robots.txt';
const largestRobotsBytes = 100 * 1024;

export function createVisitor(options: VisitOptions, turns: Turns) {
  const robotsByOrigin = new Map<string, Visit>();
  const { enter, signal } = turns;

  async function ask(
    url: string,
    { maximumBytes, refuse }: { maximumBytes?: number; refuse: (url: string) => Promise<Refusal> },
  ): Promise<Visit> {
    const limit = maximumBytes === undefined ? {} : { maximumBytes };
    const answer = await fetchUnlessRefused({ ...options, ...limit, enter, signal, url }, refuse);
    return answer.kind === 'page' && asksToSlowDown(answer)
      ? { kind: 'slow_down', page: answer }
      : answer;
  }

  async function readRobots(origin: string) {
    const known = robotsByOrigin.get(origin);
    if (known !== undefined) {
      return known;
    }
    const robots = await ask(`${origin}${robotsPath}`, {
      maximumBytes: largestRobotsBytes,
      refuse: () => Promise.resolve(undefined),
    });
    robotsByOrigin.set(origin, robots);
    if (robots.kind === 'page') {
      const answered = new URL(robots.url);
      if (answered.pathname === robotsPath) {
        robotsByOrigin.set(answered.origin, robots);
      }
    }
    return robots;
  }

  async function findRefusal(url: string): Promise<Refusal> {
    const { origin, pathname, search } = new URL(url);
    const robots = await readRobots(origin);
    if (robots.kind !== 'page') {
      return robots;
    }
    return allowsPath(robots, `${pathname}${search}`) ? undefined : { kind: 'forbidden' };
  }

  function visit(url: string) {
    return ask(url, { refuse: findRefusal });
  }

  async function open(domain: string): Promise<Visit> {
    const first = await visit(`https://${domain}/`);
    if (first.kind === 'no_domain' && !domain.startsWith('www.')) {
      return visit(`https://www.${domain}/`);
    }
    return first.kind === 'no_answer' && !signal.aborted ? visit(`http://${domain}/`) : first;
  }

  return { open, visit };
}

export async function noteVisits(answers: readonly Visit[], turns: Turns, now: Date) {
  const slowDown = answers.find((answer) => answer.kind === 'slow_down');
  if (slowDown !== undefined) {
    await turns.notePause(readRetryAfter(slowDown.page, now));
  } else if (answers.some((answer) => answer.kind === 'page' && guardsItself(answer))) {
    await turns.noteRefusal();
  } else if (answers.some(({ kind }) => kind === 'page' || kind === 'forbidden')) {
    await turns.noteAnswer();
  }
}
