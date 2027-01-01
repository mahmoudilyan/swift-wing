import {
  isPlatformDomain,
  readCompanyEmail,
  readDomainCountry,
  readInstagramAddress,
  readPhoneNumber,
} from '@swift-wing/connections';
import { readCompanyName } from '@swift-wing/enrichment';
import type { SourceCompany } from '@swift-wing/enrichment';
import { fewestProducts, findTechnology, findTechnologyName } from '@swift-wing/shared';
import type {
  CheckedCompany,
  CompanyContact,
  CompanyQuery,
  SiteCheck,
  TechnologySlug,
} from '@swift-wing/shared';

export type Verdict =
  { kind: 'changed' | 'gone' | 'outside' | 'unfit' } | { kind: 'usable'; company: CheckedCompany };

type Contacts = Pick<CheckedCompany, 'email' | 'phone'>;

const contactTests: Record<CompanyContact, (contacts: Contacts) => boolean> = {
  any: () => true,
  email: ({ email }) => email !== null,
  phone: ({ phone }) => phone !== null,
  email_or_phone: ({ email, phone }) => email !== null || phone !== null,
};

function readFirst<Value>(values: readonly string[], read: (value: string) => Value | null) {
  for (const value of values) {
    const found = read(value);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

const readPhoneCountry = (value: string) => readPhoneNumber(value)?.country ?? null;

export function findSourceCountry({ country, phones, domain }: SourceCompany) {
  return country ?? readFirst(phones, readPhoneCountry) ?? readDomainCountry(domain);
}

export function isOutside(country: string | null, { countries }: Pick<CompanyQuery, 'countries'>) {
  return country !== null && countries.length > 0 && !countries.includes(country);
}

export function canBeCompany({ domain }: Pick<SourceCompany, 'domain'>) {
  return !isPlatformDomain(domain);
}

function findCountry(source: SourceCompany, check: SiteCheck) {
  const numbers = [...check.phones, ...(check.whatsapp === null ? [] : [check.whatsapp])];
  return findSourceCountry(source) ?? readFirst(numbers, readPhoneCountry) ?? check.countryHint;
}

function chooseEmail(source: SourceCompany, check: SiteCheck) {
  const emails = [...check.emails, ...source.emails].flatMap((email) => {
    const usable = readCompanyEmail(email);
    return usable === undefined ? [] : [usable];
  });
  const home = source.domain.replace(/^www\./, '');
  return emails.find((email) => email.endsWith(`@${home}`)) ?? emails[0] ?? null;
}

function choosePhone(source: SourceCompany, check: SiteCheck, country: string | null) {
  const listed = readFirst(source.phones, (phone) => readPhoneNumber(phone, country)?.text ?? null);
  return check.phones[0] ?? listed ?? check.whatsapp;
}

function isGone(check: SiteCheck, { technologies, match }: CompanyQuery) {
  if (check.state !== 'live') {
    return check.state === 'gone';
  }
  const isUsed = (slug: TechnologySlug) => check.technologies.includes(slug);
  return match === 'all' ? !technologies.every(isUsed) : !technologies.some(isUsed);
}

const isStorePlatform = (slug: TechnologySlug) => findTechnology(slug)?.category === 'store';

function hasMovedAway(
  { state, technologies: seen }: SiteCheck,
  { technologies }: Pick<CompanyQuery, 'technologies'>,
  searched: readonly TechnologySlug[],
) {
  const platforms = seen.filter(isStorePlatform);
  return (
    state === 'blocked' &&
    searched.some(isStorePlatform) &&
    platforms.length > 0 &&
    !platforms.some((slug) => technologies.includes(slug))
  );
}

function lacksEvery({ missingTechnologies = [] }: SiteCheck, slugs: readonly TechnologySlug[]) {
  return slugs.every((slug) => missingTechnologies.includes(slug));
}

function listUses({ state, technologies }: SiteCheck, searched: readonly TechnologySlug[]) {
  return [...new Set(state === 'live' ? technologies : [...searched, ...technologies])];
}

export function hasFewProducts(check: SiteCheck, searched: readonly TechnologySlug[]) {
  const platforms = listUses(check, searched).filter(isStorePlatform);
  return (
    platforms.length > 0 &&
    platforms.every((slug) => slug === 'woocommerce') &&
    (check.productCount ?? 0) < fewestProducts
  );
}

export function judgeCompany(
  source: SourceCompany,
  check: SiteCheck,
  { query, searched }: { query: CompanyQuery; searched: readonly TechnologySlug[] },
): Verdict {
  if (isGone(check, query)) {
    return { kind: 'gone' };
  }
  if (hasMovedAway(check, query, searched)) {
    return { kind: 'changed' };
  }
  const country = findCountry(source, check);
  if (isOutside(country, query)) {
    return { kind: 'outside' };
  }
  const email = chooseEmail(source, check);
  const phone = choosePhone(source, check, country);
  if (
    !lacksEvery(check, query.without) ||
    !contactTests[query.contact]({ email, phone }) ||
    (query.needsProducts && hasFewProducts(check, searched))
  ) {
    return { kind: 'unfit' };
  }
  return {
    kind: 'usable',
    company: {
      domain: source.domain,
      name: readCompanyName(source.title, source.domain),
      countryCode: country,
      email,
      phone,
      technologies: listUses(check, searched).map(findTechnologyName),
      checkedOn: check.state === 'live' ? check.checkedAt.toISOString().slice(0, 10) : null,
      whatsapp: check.whatsapp,
      instagram: check.instagram ?? readFirst(source.links, readInstagramAddress),
    },
  };
}
