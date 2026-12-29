import type { CheckSite, SiteCheck, TechnologySlug, WebsiteState } from '@swift-wing/shared';
import { readRetryAfter } from './asks-to-slow-down.ts';
import { detectByAddress, detectTechnologies } from './detect-technologies.ts';
import type { Page } from './fetch-page.ts';
import { findCountryHint } from './find-country-hint.ts';
import { isChallenge, isParked } from './judge-page.ts';
import { openTurns } from './open-turns.ts';
import { readContacts } from './read-contacts.ts';
import { createVisitor } from './visit-page.ts';
import type { SiteOptions, Visit } from './visit-page.ts';

export type SiteCheckOptions = SiteOptions;

const defaultTimeoutMs = 8000;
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

  return async (domain) => {
    const turns = openTurns(pace, timeoutMs);
    try {
      const answer = await createVisitor(options, turns).open(domain);
      if (answer.kind === 'slow_down') {
        await turns.notePause(readRetryAfter(answer.page, now()));
      } else if (answer.kind === 'page' || answer.kind === 'forbidden') {
        await turns.noteAnswer();
      }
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
