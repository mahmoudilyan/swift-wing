import type { WorkspaceSummary } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../format-count.ts';

type Credits = WorkspaceSummary['credits'];

const dayAndMonth = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});

export function describeCredits({ left, total, used }: Credits) {
  if (left === null || total === null) {
    return { label: `${formatCount(used, 'credit')} used this month`, share: null };
  }
  return left === 0
    ? { label: 'No credits left', share: 0 }
    : { label: `${formatCount(left, 'credit')} left`, share: left / total };
}

export function describeRenewal({ monthly, renewsOn }: Credits) {
  const date = dayAndMonth.format(new Date(renewsOn));
  return monthly === null
    ? `There is no monthly limit. Counting starts again on ${date}.`
    : `${formatNumber(monthly)} more arrive on ${date}.`;
}

export function describePlan({ credits, plan }: Pick<WorkspaceSummary, 'credits' | 'plan'>) {
  const monthly =
    credits.monthly === null
      ? 'No monthly limit'
      : `${formatCount(credits.monthly, 'credit')} a month`;
  return plan === null ? monthly : `${plan.name}, ${monthly}`;
}
