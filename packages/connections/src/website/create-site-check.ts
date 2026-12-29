import type {
  CheckSite,
  SiteCheck,
  SitePace,
  TechnologySlug,
  WebsiteState,
} from '@swift-wing/shared';
import type { FindAddresses } from '../safe-address.ts';
import { asksToSlowDown, guardsItself, readRetryAfter } from './asks-to-slow-down.ts';
import { detectByAddress, detectTechnologies } from './detect-technologies.ts';
import { fetchPage } from './fetch-page.ts';
import type { Page, PageAnswer } from './fetch-page.ts';
import { findCountryHint } from './find-country-hint.ts';
import { isChallenge, isParked } from './judge-page.ts';
import { openTurns } from './open-turns.ts';
import type { Turns } from './open-turns.ts';
import { readContacts } from './read-contacts.ts';
import { allowsHome } from './read-robots.ts';

export type SiteCheckOptions = {
  userAgent: string;
  now: () => Date;
  allowsPrivate?: boolean;
  findAddresses?: FindAddresses;
  pace?: SitePace;
  timeoutMs?: number;
};

type Visit = { kind: 'forbidden' } | { kind: 'slow_down'; page: Page } | PageAnswer;

const defaultTimeoutMs = 8000;
const largestRobotsBytes = 100 * 1024;
const goneStatuses: readonly number[] = [404, 410];

export function createSiteCheck({
  now,
  pace,
  timeoutMs = defaultTimeoutMs,
  ...options
}: SiteCheckOptions): CheckSite {
  function close(
    state: WebsiteState,
    technologies: readonly TechnologySlug[] = [],
    found: Partial<SiteCheck> = {},
  ): SiteCheck {
    return {
      state,
      technologies,
      missingTechnologies: [],
      countryHint: null,
      emails: [],
      phones: [],
      whatsapp: null,
      instagram: null,
      checkedAt: now(),
      ...found,
    };
  }

  async function ask(url: string, { enter, signal }: Turns, maximumBytes?: number): Promise<Visit> {
    const limit = maximumBytes === undefined ? {} : { maximumBytes };
    const answer = await fetchPage({ ...options, ...limit, enter, signal, url });
    return answer.kind === 'page' && asksToSlowDown(answer)
      ? { kind: 'slow_down', page: answer }
      : answer;
  }

  async function visit(origin: string, turns: Turns): Promise<Visit> {
    const robots = await ask(`${origin}/robots.txt`, turns, largestRobotsBytes);
    if (robots.kind !== 'page') {
      return robots;
    }
    return allowsHome(robots) ? ask(`${origin}/`, turns) : { kind: 'forbidden' };
  }

  async function open(domain: string, turns: Turns): Promise<Visit> {
    const first = await visit(`https://${domain}`, turns);
    if (first.kind === 'no_domain' && !domain.startsWith('www.')) {
      return visit(`https://www.${domain}`, turns);
    }
    return first.kind === 'no_answer' && !turns.signal.aborted
      ? visit(`http://${domain}`, turns)
      : first;
  }

  function readPage(page: Page): SiteCheck {
    if (goneStatuses.includes(page.status)) {
      return close('gone');
    }
    if (page.status < 200 || page.status >= 300) {
      return close('blocked', detectByAddress(page.addresses));
    }
    const { technologies, missingTechnologies } = detectTechnologies(page);
    if (technologies.length === 0 && isParked(page)) {
      return close('gone');
    }
    if (technologies.length === 0 && (page.isCut || isChallenge(page))) {
      return close('blocked', detectByAddress(page.addresses));
    }
    const countryHint = findCountryHint(page.text);
    return close('live', technologies, {
      ...(page.isCut ? { isCut: true } : {}),
      missingTechnologies,
      countryHint,
      ...readContacts(page.text, countryHint),
    });
  }

  function readAnswer(answer: Visit, addresses: readonly string[]): SiteCheck {
    if (answer.kind === 'page') {
      try {
        return readPage(answer);
      } catch {
        return close('blocked', detectByAddress(addresses));
      }
    }
    return answer.kind === 'no_domain'
      ? close('gone')
      : close('blocked', detectByAddress(addresses));
  }

  async function noteVisit(answer: Visit, turns: Turns) {
    if (answer.kind === 'slow_down') {
      await turns.notePause(readRetryAfter(answer.page, now()));
    } else if (answer.kind === 'page' && guardsItself(answer)) {
      await turns.noteRefusal();
    } else if (answer.kind === 'page' || answer.kind === 'forbidden') {
      await turns.noteAnswer();
    }
  }

  return async (domain) => {
    const turns = openTurns(pace, timeoutMs);
    try {
      const answer = await open(domain, turns);
      await noteVisit(answer, turns);
      const network = turns.readNetwork();
      return (
        turns.readWait() ?? {
          ...readAnswer(answer, turns.readAddresses()),
          ...(network === undefined ? {} : { network }),
        }
      );
    } finally {
      turns.close();
    }
  };
}
