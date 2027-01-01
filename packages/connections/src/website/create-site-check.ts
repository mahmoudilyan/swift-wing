import type { CheckSite, SiteCheck, TechnologySlug, WebsiteState } from '@swift-wing/shared';
import { countProducts } from './count-products.ts';
import { detectByAddress, detectTechnologies } from './detect-technologies.ts';
import type { Page } from './fetch-page.ts';
import { findCountryHint } from './find-country-hint.ts';
import { findTools } from './find-tools.ts';
import { isChallenge, isParked } from './judge-page.ts';
import { openTurns } from './open-turns.ts';
import { readContacts } from './read-contacts.ts';
import { readStoreFacts } from './read-store-facts.ts';
import type { ToolSources } from './tool-sources.ts';
import { createVisitor, noteVisits } from './visit-page.ts';
import type { SiteOptions, Visit } from './visit-page.ts';

export type SiteCheckOptions = SiteOptions & { toolSources?: ToolSources };

const defaultTimeoutMs = 15_000;
const goneStatuses: readonly number[] = [404, 410];

function countsProducts({ technologies }: SiteCheck) {
  return technologies.includes('woocommerce');
}

export function createSiteCheck({
  now,
  pace,
  timeoutMs = defaultTimeoutMs,
  toolSources,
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
      tiktok: null,
      snapchat: null,
      commercialRegistration: null,
      productCount: null,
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
      ...readStoreFacts(page.text),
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
      const { open, visit } = createVisitor(options, turns);
      const answer = await open(domain);
      await noteVisits([answer], turns, now());
      const network = turns.readNetwork();
      const wait = turns.readWait();
      if (wait !== undefined) {
        return wait;
      }
      const check = readAnswer(answer, turns.readAddresses());
      const found = { ...check, ...(network === undefined ? {} : { network }) };
      if (answer.kind !== 'page' || check.state !== 'live') {
        return found;
      }
      const [tools, productCount] = await Promise.all([
        findTools(answer, toolSources),
        countsProducts(check) ? countProducts(answer, { now, turns, visit }) : check.productCount,
      ]);
      return { ...found, productCount, tools };
    } finally {
      turns.close();
    }
  };
}
