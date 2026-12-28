import type { Billing } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../format-count.ts';
import { formatDay, formatMonth } from '../format-day.ts';

type Credits = Billing['credits'];

function describeNoLimit({ setup }: Billing) {
  return setup === 'not_set_up'
    ? 'There is no monthly limit on this server.'
    : 'This workspace has no monthly limit.';
}

export function describeCreditsNote(billing: Billing) {
  const { credits, month, renewsOn, status } = billing;
  if (credits.total === null) {
    return describeNoLimit(billing);
  }
  if (status === 'renewing') {
    return `Your ${formatMonth(month)} credits arrive when the payment goes through, usually within minutes.`;
  }
  if (credits.left === 0) {
    return 'Runs and workflows wait. They carry on by themselves once there are credits.';
  }
  return credits.next === 0
    ? `No credits arrive on ${formatDay(renewsOn)}.`
    : `${formatNumber(credits.next ?? 0)} more arrive on ${formatDay(renewsOn)}.`;
}

export function describeBought({ boughtLeft, left }: Credits) {
  if (boughtLeft === 0) {
    return null;
  }
  const share = boughtLeft === left ? 'All' : formatNumber(boughtLeft);
  const verb = boughtLeft === 1 && boughtLeft !== left ? 'was' : 'were';
  return `${share} of the credits left ${verb} bought. They don't expire.`;
}

export function describeUsed({ left, total, used }: Credits) {
  return total === null || left === null
    ? { title: `${formatNumber(used)} used`, note: null }
    : {
        title: `${formatNumber(left)} left`,
        note: `${formatNumber(used)} of ${formatNumber(total)} used`,
      };
}

export function measureCredits({ lookups, search, total, used }: Credits) {
  const whole = Math.max(total ?? 0, used, 1);
  return { lookups: lookups / whole, search: search / whole };
}

export function describeCreditCount(credits: number) {
  return formatCount(credits, 'credit');
}
