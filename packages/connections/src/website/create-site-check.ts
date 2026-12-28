import type { CheckSite, SiteCheck, TechnologySlug, WebsiteState } from '@swift-wing/shared';
import type { FindAddresses } from '../safe-address.ts';
import { detectByAddress, detectTechnologies } from './detect-technologies.ts';
import { fetchPage } from './fetch-page.ts';
import type { Page, PageAnswer } from './fetch-page.ts';
import { findCountryHint } from './find-country-hint.ts';
import { isChallenge, isParked } from './judge-page.ts';
import { readContacts } from './read-contacts.ts';
import { allowsHome } from './read-robots.ts';

export type SiteCheckOptions = {
  userAgent: string;
  now: () => Date;
  allowsPrivate?: boolean;
  findAddresses?: FindAddresses;
  timeoutMs?: number;
};

type Visit = { kind: 'forbidden' } | PageAnswer;

const defaultTimeoutMs = 8000;
const largestRobotsBytes = 100 * 1024;
const goneStatuses: readonly number[] = [404, 410];

export function createSiteCheck({
  now,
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

  async function visit(origin: string, signal: AbortSignal): Promise<Visit> {
    const robots = await fetchPage({
      ...options,
      signal,
      url: `${origin}/robots.txt`,
      maximumBytes: largestRobotsBytes,
    });
    if (robots.kind !== 'page') {
      return robots;
    }
    return allowsHome(robots)
      ? fetchPage({ ...options, signal, url: `${origin}/` })
      : { kind: 'forbidden' };
  }

  async function open(domain: string): Promise<Visit> {
    const signal = AbortSignal.timeout(timeoutMs);
    const first = await visit(`https://${domain}`, signal);
    if (first.kind === 'no_domain' && !domain.startsWith('www.')) {
      return visit(`https://www.${domain}`, signal);
    }
    return first.kind === 'no_answer' && !signal.aborted
      ? visit(`http://${domain}`, signal)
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
      missingTechnologies,
      countryHint,
      ...readContacts(page.text, countryHint),
    });
  }

  return async (domain) => {
    const answer = await open(domain);
    if (answer.kind === 'page') {
      return readPage(answer);
    }
    return close(answer.kind === 'no_domain' ? 'gone' : 'blocked');
  };
}
