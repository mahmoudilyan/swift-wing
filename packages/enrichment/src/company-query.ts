import { countries, findTechnology } from '@swift-wing/shared';
import type { CompanyQuery, TechnologySearchMode, TechnologySlug } from '@swift-wing/shared';

export type CompanyBranch = {
  technologies: readonly TechnologySlug[];
  terms: readonly string[];
  mode: TechnologySearchMode;
};
export type CountryScope = 'known' | 'with_unknown';
export type CompanyCondition =
  | readonly ['country_iso_code', 'in' | 'not_in', readonly string[]]
  | readonly ['last_visited', '>', string];
export type CompanyFilters = {
  terms: readonly string[];
  mode: TechnologySearchMode;
  conditions: readonly CompanyCondition[];
};

export type SourceCompany = {
  domain: string;
  title: string;
  country: string | null;
  emails: string[];
  phones: string[];
  links: string[];
};
export type CompanyPage = {
  companies: SourceCompany[];
  total: number;
  cursor: string | null;
  isLast: boolean;
};

export const companyExampleCount = 10;
const callPriceMicros = 12_000;
const foundDomainPriceMicros = 1200;
const smallestPage = 5;
const largestPage = 100;
const readForEachWanted = 1.25;
const dayMs = 24 * 60 * 60 * 1000;

export function readCompanyPagePrice(limit: number) {
  return callPriceMicros + limit * foundDomainPriceMicros;
}

export function readCompanyPageSize(requestedCount: number, branchCount: number) {
  const wanted = (requestedCount * readForEachWanted) / branchCount;
  const pageCount = Math.ceil(wanted / largestPage);
  return Math.max(smallestPage, Math.ceil(wanted / pageCount));
}

function createBranch(slugs: readonly TechnologySlug[]): CompanyBranch {
  const found = slugs.map((slug) => findTechnology(slug)).filter((entry) => entry !== undefined);
  return {
    technologies: found.map(({ slug }) => slug),
    terms: found.flatMap(({ searchTerms }) => searchTerms),
    mode: found.some(({ searchMode }) => searchMode === 'strict_entry') ? 'strict_entry' : 'entry',
  };
}

export function listCompanyBranches({
  technologies,
  match,
}: Pick<CompanyQuery, 'match' | 'technologies'>): CompanyBranch[] {
  return match === 'all'
    ? [createBranch(technologies)]
    : technologies.map((slug) => createBranch([slug]));
}

export function isExactCount(branches: readonly CompanyBranch[]) {
  const isStore = (slug: TechnologySlug) => findTechnology(slug)?.category === 'store';
  return branches.length === 1 || branches.every(({ technologies }) => technologies.every(isStore));
}

function describeCountries(selected: readonly string[], scope: CountryScope): CompanyCondition[] {
  if (selected.length === 0) {
    return [];
  }
  if (scope === 'known') {
    return [['country_iso_code', 'in', selected]];
  }
  const others = countries.map(({ code }) => code).filter((code) => !selected.includes(code));
  return [['country_iso_code', 'not_in', others]];
}

export function describeCompanyFilters(
  { countries: selected, seenWithinDays }: Pick<CompanyQuery, 'countries' | 'seenWithinDays'>,
  { terms, mode }: CompanyBranch,
  { scope, at }: { scope: CountryScope; at: Date },
): CompanyFilters {
  const firstDay = new Date(at.getTime() - seenWithinDays * dayMs).toISOString().slice(0, 10);
  return {
    terms,
    mode,
    conditions: [
      ...describeCountries(selected, scope),
      ['last_visited', '>', `${firstDay} 00:00:00 +00:00`],
    ],
  };
}
