import {
  countPayable,
  maximumListLeads,
  maximumPeopleAdded,
  personPriceMicros,
} from '@swift-wing/shared';
import { formatCount, formatNumber } from '../../format-count.ts';
import type { Match } from './describe-match.ts';

type Wish = { match: Pick<Match, 'isExact' | 'matchCount'>; creditsLeft: number | null };

const startingAmount = 500;

function countAffordable(creditsLeft: number | null) {
  return creditsLeft === null ? maximumPeopleAdded : countPayable(creditsLeft, personPriceMicros);
}

export function suggestAmount({ match, creditsLeft }: Wish) {
  return Math.min(startingAmount, match.matchCount, countAffordable(creditsLeft));
}

export function hasTooFewCredits(amount: number | null, creditsLeft: number | null) {
  return creditsLeft !== null && Math.max(1, amount ?? 0) > countAffordable(creditsLeft);
}

function describeTooFew(matchCount: number) {
  return matchCount === 1
    ? 'Only 1 person matches.'
    : `Only ${formatNumber(matchCount)} people match.`;
}

function describeShortage(creditsLeft: number) {
  const left = `You have ${formatCount(creditsLeft, 'credit')} left`;
  const people = countAffordable(creditsLeft);
  if (people === 0) {
    return `${left}.`;
  }
  return `${left}, enough for ${formatNumber(people)} ${people === 1 ? 'person' : 'people'}.`;
}

export function findAmountProblem(amount: number | null, { match, creditsLeft }: Wish) {
  if (hasTooFewCredits(amount, creditsLeft)) {
    return describeShortage(creditsLeft ?? 0);
  }
  if (amount === null || amount === 0) {
    return 'Enter how many people to add.';
  }
  if (match.isExact && amount > match.matchCount) {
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
