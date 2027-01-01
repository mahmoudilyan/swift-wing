import {
  countCompanies,
  countPayable,
  countries,
  estimateCheckSeconds,
  fewestProducts,
  isCountedBeforeChecks,
  maximumCompaniesAdded,
  maximumListLeads,
} from '@swift-wing/shared';
import type {
  CompanyContact,
  CompanyPreview,
  CompanyQuery,
  FoundCompany,
} from '@swift-wing/shared';
import { formatCount, formatNumber } from '../../format-count.ts';
import {
  describePlace,
  isOnlyStores,
  nameAnyTechnology,
  nameTechnologies,
} from './company-form.ts';
import type { CompanyForm } from './company-form.ts';

export type CompanyMatch = Extract<CompanyPreview, { status: 'done' }>;
export type CompanyCount = { count: number; isUpTo: boolean; noun: Noun };
type Noun = { one: string; many: string };

export const contactLabels: Record<CompanyContact, string> = {
  any: 'With or without a contact',
  email: 'Only with an email address',
  phone: 'Only with a phone number',
  email_or_phone: 'Only with an email address or a phone number',
};

const contactWords: Record<Exclude<CompanyContact, 'any'>, string> = {
  email: 'an email address',
  phone: 'a phone number',
  email_or_phone: 'an email address or a phone number',
};
const countryNames = new Map(countries.map(({ code, name }) => [code, name]));
const shownExamples = 10;
const startingAmount = 500;
const mostAdded = Math.min(maximumCompaniesAdded, maximumListLeads);

function chooseNoun({ technologies }: CompanyQuery): Noun {
  return isOnlyStores(technologies)
    ? { one: 'store', many: 'stores' }
    : { one: 'company', many: 'companies' };
}

export function countMatch(query: CompanyQuery, match: CompanyMatch): CompanyCount {
  return {
    count: countCompanies(query, match),
    isUpTo: !match.isExact || isCountedBeforeChecks(query),
    noun: chooseNoun(query),
  };
}

export function formatCompanies(count: number) {
  return `${formatNumber(count)} ${count === 1 ? 'company' : 'companies'}`;
}

export function describeNumber({ count, isUpTo }: CompanyCount) {
  return isUpTo && count > 0 ? `Up to ${formatNumber(count)}` : formatNumber(count);
}

export function describeMatchCount(total: CompanyCount) {
  const { count, noun } = total;
  return `${describeNumber(total)} ${count === 1 ? noun.one : noun.many} match${count === 1 ? 'es' : ''}`;
}

export function describeParts(
  { countries: chosen, includeUnknownCountry }: CompanyQuery,
  { matchCount, unknownCountryCount }: CompanyMatch,
) {
  if (chosen.length === 0) {
    return undefined;
  }
  const known = `${formatNumber(matchCount)} in ${describePlace(chosen)}`;
  const unknown = `${formatNumber(unknownCountryCount)} with no country at the source`;
  return includeUnknownCountry ? `${known}, ${unknown}.` : `${known}. ${unknown} left out.`;
}

export function nameUnknownChoice(match: Pick<CompanyMatch, 'unknownCountryCount'> | null) {
  const added = match === null ? 'companies' : formatNumber(match.unknownCountryCount);
  return `Add ${added} with no country at the source`;
}

export function describeChecks({ leaveOutKnown }: Pick<CompanyForm, 'leaveOutKnown'>) {
  const others = leaveOutKnown ? ', or in your lists already,' : '';
  return `Each website is checked before you pay. Companies that are gone${others} are left out.`;
}

export function explainUpTo(
  { contact, needsProducts, without }: CompanyQuery,
  { isExact }: CompanyMatch,
) {
  const checks = [
    ...(contact === 'any' ? [] : [`shows ${contactWords[contact]}`]),
    ...(without.length === 0 ? [] : [`has no ${nameAnyTechnology(without)}`]),
    ...(needsProducts ? [`sells ${String(fewestProducts)} products or more`] : []),
  ];
  return [
    ...(checks.length === 0
      ? []
      : [
          `Whether a website ${checks.join(' and ')} is only known once it is checked, so you may get fewer.`,
        ]),
    ...(isExact ? [] : ['A company that uses several of these tools is counted more than once.']),
  ].join(' ');
}

function nameOne(slug: string) {
  return nameTechnologies([slug]);
}

function hasContact({ hasEmail, hasPhone }: FoundCompany, contact: CompanyContact) {
  const tests: Record<CompanyContact, boolean> = {
    any: true,
    email: hasEmail,
    phone: hasPhone,
    email_or_phone: hasEmail || hasPhone,
  };
  return tests[contact];
}

export function chooseExamples(query: CompanyQuery, { companies }: CompanyMatch) {
  const { contact, includeUnknownCountry, needsProducts, without } = query;
  return companies
    .filter(
      (company) =>
        (includeUnknownCountry || company.isCountryKnown) &&
        hasContact(company, contact) &&
        !(needsProducts && company.hasFewProducts) &&
        !without.some((slug) => company.technologies.includes(slug)),
    )
    .slice(0, shownExamples)
    .map((company) => ({
      domain: company.domain,
      name: company.name,
      country: countryNames.get(company.country ?? '') ?? null,
      uses: company.technologies.map(nameOne).join(', '),
    }));
}

export type CompanyExample = ReturnType<typeof chooseExamples>[number];

export function describeNobody(query: CompanyQuery, { unknownCountryCount }: CompanyMatch) {
  if (!query.includeUnknownCountry && unknownCountryCount > 0) {
    return `For ${formatCompanies(unknownCountryCount)} the source knows no country. Add them, or choose more countries.`;
  }
  return query.match === 'all'
    ? 'Ask for any of these tools instead of all of them, or choose more countries.'
    : 'Choose more countries or tools, or websites that were seen longer ago.';
}

const minute = 60;
const hour = 60 * minute;
const day = 24 * hour;

function describeSeconds(seconds: number) {
  if (seconds < 1.5 * minute) {
    return 'a minute';
  }
  const [size, noun] =
    seconds < 1.5 * hour ? [minute, 'minute'] : seconds < 2 * day ? [hour, 'hour'] : [day, 'day'];
  return formatCount(Math.round(seconds / size), noun);
}

export function describeCheckTime(
  query: CompanyQuery | null,
  { amount, storeSeconds }: { amount: number | null; storeSeconds: number },
) {
  if (query === null || amount === null || amount === 0) {
    return undefined;
  }
  const { technologies } = query;
  const seconds = estimateCheckSeconds({ companyCount: amount, storeSeconds, technologies });
  return `Takes about ${describeSeconds(seconds)}, or longer while other lists are built. Each website is checked first.`;
}

type Purse = { creditsLeft: number | null; priceMicros: number };
type Wish = Purse & { total: CompanyCount };

function countAffordable({ creditsLeft, priceMicros }: Purse) {
  return creditsLeft === null ? mostAdded : countPayable(creditsLeft, priceMicros);
}

export function suggestAmount({ total, ...purse }: Wish) {
  return Math.min(startingAmount, total.count, countAffordable(purse));
}

export function hasTooFewCredits(amount: number | null, purse: Purse) {
  return purse.creditsLeft !== null && Math.max(1, amount ?? 0) > countAffordable(purse);
}

export function findAmountProblem(amount: number | null, { total, ...purse }: Wish) {
  if (hasTooFewCredits(amount, purse)) {
    return `You have ${formatCount(purse.creditsLeft ?? 0, 'credit')} left, enough for ${formatCompanies(countAffordable(purse))}.`;
  }
  if (amount === null || amount === 0) {
    return 'Enter how many companies to add.';
  }
  if (amount > total.count) {
    const { count, noun } = total;
    return count === 1
      ? `Only 1 ${noun.one} matches.`
      : `Only ${formatNumber(count)} ${noun.many} match.`;
  }
  return amount > mostAdded
    ? `Add at most ${formatNumber(mostAdded)} companies at a time.`
    : undefined;
}
