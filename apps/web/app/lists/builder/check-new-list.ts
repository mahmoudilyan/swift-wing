import {
  countPayable,
  maximumListLeads,
  maximumPeopleAdded,
  maximumToolCompanies,
  personPriceMicros,
  microsPerCredit,
  toMicros,
  toolCompanyPriceMicros,
} from '@swift-wing/shared';
import { formatCount, formatNumber } from '../../format-count.ts';
import type { Match } from './describe-match.ts';

type Wish = {
  match: Pick<Match, 'companyCount' | 'isExact' | 'matchCount'>;
  creditsLeft: number | null;
};
type FullWish = Wish & { companies: number | null };

const startingAmount = 500;
const startingCompanies = 20;
const peopleAtEach = 10;

function countAffordable(creditsLeft: number | null, priceMicros = personPriceMicros) {
  return creditsLeft === null ? Infinity : Math.max(0, countPayable(creditsLeft, priceMicros));
}

function takeCompanies(creditsLeft: number | null, companies: number | null) {
  return creditsLeft === null
    ? null
    : (toMicros(creditsLeft) - (companies ?? 0) * toolCompanyPriceMicros) / microsPerCredit;
}

export function suggestCompanies({ creditsLeft, match }: Wish) {
  const priceMicros = toolCompanyPriceMicros + peopleAtEach * personPriceMicros;
  return match.companyCount === null
    ? null
    : Math.min(startingCompanies, match.companyCount, countAffordable(creditsLeft, priceMicros));
}

export function suggestAmount({ companies, creditsLeft, match }: FullWish) {
  const affordable = countAffordable(takeCompanies(creditsLeft, companies));
  return match.companyCount === null
    ? Math.min(startingAmount, match.matchCount, affordable)
    : Math.min((companies ?? 0) * peopleAtEach, maximumPeopleAdded, affordable);
}

export function hasTooFewCredits(
  amount: number | null,
  creditsLeft: number | null,
  companies: number | null = null,
) {
  return Math.max(1, amount ?? 0) > countAffordable(takeCompanies(creditsLeft, companies));
}

export function hasTooFewForCompanies(companies: number | null, creditsLeft: number | null) {
  return Math.max(1, companies ?? 0) > countAffordable(creditsLeft, toolCompanyPriceMicros);
}

function describeTooFew(matchCount: number) {
  return matchCount === 1
    ? 'Only 1 person matches.'
    : `Only ${formatNumber(matchCount)} people match.`;
}

function describeShortage(creditsLeft: number, count: number, noun: readonly [string, string]) {
  const left = `You have ${formatCount(creditsLeft, 'credit')} left`;
  return count === 0
    ? `${left}.`
    : `${left}, enough for ${formatNumber(count)} ${count === 1 ? noun[0] : noun[1]}.`;
}

function describePeopleShortage(creditsLeft: number, companies: number | null) {
  const rest = Math.max(0, takeCompanies(creditsLeft, companies) ?? 0);
  const people = countAffordable(rest);
  if (companies === null) {
    return describeShortage(creditsLeft, people, ['person', 'people']);
  }
  const words = `After the companies you have ${formatCount(rest, 'credit')} left`;
  return people === 0
    ? `${words}.`
    : `${words}, enough for ${formatNumber(people)} ${people === 1 ? 'person' : 'people'}.`;
}

export function findCompaniesProblem(companies: number | null, { creditsLeft, match }: Wish) {
  const { companyCount } = match;
  if (companyCount === null) {
    return undefined;
  }
  if (hasTooFewForCompanies(companies, creditsLeft)) {
    const payable = countAffordable(creditsLeft, toolCompanyPriceMicros);
    return describeShortage(creditsLeft ?? 0, payable, ['company', 'companies']);
  }
  if (companies === null || companies === 0) {
    return 'Enter how many companies to look in.';
  }
  if (companies > companyCount) {
    return companyCount === 1
      ? 'Only 1 company matches.'
      : `Only ${formatNumber(companyCount)} companies match.`;
  }
  return companies > maximumToolCompanies
    ? `Look in at most ${formatNumber(maximumToolCompanies)} companies at a time.`
    : undefined;
}

export function findAmountProblem(
  amount: number | null,
  { companies, creditsLeft, match }: FullWish,
) {
  if (hasTooFewCredits(amount, creditsLeft, companies)) {
    return describePeopleShortage(creditsLeft ?? 0, companies);
  }
  if (amount === null || amount === 0) {
    return 'Enter how many people to add.';
  }
  if (match.companyCount === null && match.isExact && amount > match.matchCount) {
    return describeTooFew(match.matchCount);
  }
  return amount > maximumPeopleAdded
    ? `Add at most ${formatNumber(maximumPeopleAdded)} people at a time.`
    : undefined;
}

export function findSizeProblem({ matchCount }: Pick<Match, 'matchCount'>) {
  return matchCount > maximumListLeads
    ? `A list holds at most ${formatNumber(maximumListLeads)} leads. Add a rule.`
    : undefined;
}
