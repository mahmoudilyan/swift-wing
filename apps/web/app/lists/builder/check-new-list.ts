import { maximumListLeads, maximumPeopleAdded } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../../format-count.ts';
import type { Match } from './describe-match.ts';

type Wish = { match: Pick<Match, 'isExact' | 'matchCount'>; creditsLeft: number | null };

const startingAmount = 500;

export function suggestAmount({ match, creditsLeft }: Wish) {
  return Math.min(startingAmount, match.matchCount, creditsLeft ?? startingAmount);
}

export function hasTooFewCredits(amount: number | null, creditsLeft: number | null) {
  return creditsLeft !== null && (creditsLeft === 0 || (amount ?? 0) > creditsLeft);
}

function describeTooFew(matchCount: number) {
  return matchCount === 1
    ? 'Only 1 person matches.'
    : `Only ${formatNumber(matchCount)} people match.`;
}

export function findAmountProblem(amount: number | null, { match, creditsLeft }: Wish) {
  if (hasTooFewCredits(amount, creditsLeft)) {
    return `You have ${formatCount(creditsLeft ?? 0, 'credit')} left.`;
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
