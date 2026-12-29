import type { SitePace } from '@swift-wing/shared';
import type { FindAddresses } from '../safe-address.ts';
import { asksToSlowDown } from './asks-to-slow-down.ts';
import { fetchPage } from './fetch-page.ts';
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

const largestRobotsBytes = 100 * 1024;

export function createVisitor(options: VisitOptions, turns: Turns) {
  const robotsByOrigin = new Map<string, Visit>();
  const { enter, signal } = turns;

  async function ask(url: string, maximumBytes?: number): Promise<Visit> {
    const limit = maximumBytes === undefined ? {} : { maximumBytes };
    const answer = await fetchPage({ ...options, ...limit, enter, signal, url });
    return answer.kind === 'page' && asksToSlowDown(answer)
      ? { kind: 'slow_down', page: answer }
      : answer;
  }

  async function readRobots(origin: string) {
    const known = robotsByOrigin.get(origin);
    const robots = known ?? (await ask(`${origin}/robots.txt`, largestRobotsBytes));
    robotsByOrigin.set(origin, robots);
    return robots;
  }

  async function visit(url: string): Promise<Visit> {
    const { origin, pathname, search } = new URL(url);
    const robots = await readRobots(origin);
    if (robots.kind !== 'page') {
      return robots;
    }
    return allowsPath(robots, `${pathname}${search}`) ? ask(url) : { kind: 'forbidden' };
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
