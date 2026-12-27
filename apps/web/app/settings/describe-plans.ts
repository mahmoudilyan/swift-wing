import type { Billing, BillingPlan } from '@swift-wing/shared';
import { formatPrice } from '@swift-wing/shared';
import { formatCount } from '../format-count.ts';
import { formatDay } from '../format-day.ts';

export type PlanAction =
  | { kind: 'text'; text: string; isSoft: boolean }
  | { kind: 'keep'; label: string }
  | { kind: 'change'; label: string; isDisabled: boolean };

const unpaid: readonly Billing['status'][] = ['payment_due', 'renewing'];

function say(text: string, isSoft = false): PlanAction {
  return { kind: 'text', text, isSoft };
}

function pickCurrentAction({ current, isAdmin }: Billing): PlanAction {
  const isLeaving = current !== null && (current.endsOn !== null || current.nextPlanName !== null);
  return isAdmin && isLeaving ? { kind: 'keep', label: `Keep ${current.name}` } : say('Your plan');
}

export function pickPlanAction({ name, state }: BillingPlan, billing: Billing): PlanAction | null {
  if (state === 'current') {
    return pickCurrentAction(billing);
  }
  if (!billing.isAdmin) {
    return null;
  }
  if (state === 'next') {
    return say(`Starts ${formatDay(billing.renewsOn)}`);
  }
  if (state === 'covered') {
    return say('You have more already', true);
  }
  const { current, status } = billing;
  return {
    kind: 'change',
    label: current === null ? `Choose ${name}` : `Change to ${name}`,
    isDisabled: current !== null && unpaid.includes(status),
  };
}

function describeFreeCredits({ credits }: Billing) {
  return credits.free === null || credits.free === 0
    ? null
    : `${formatCount(credits.free, 'free credit')} a month`;
}

function describeEnd(billing: Billing) {
  const { current } = billing;
  const free = describeFreeCredits(billing);
  if (current === null) {
    return free === null ? null : `You get ${free}.`;
  }
  if (current.endsOn === null) {
    return null;
  }
  const end = `${current.name} ends on ${formatDay(current.endsOn)}.`;
  return free === null ? end : `${end} After that you get ${free}.`;
}

export function describePlanNotes(billing: Billing) {
  return [
    'A bigger plan starts today. A smaller one starts next month.',
    describeEnd(billing),
    billing.isTaxExtra ? 'Prices are plus tax.' : null,
    billing.isAdmin ? null : 'Only an admin of this workspace can change the plan or buy credits.',
  ].filter((note) => note !== null);
}

export function canCancelPlan({ current, isAdmin }: Billing) {
  return isAdmin && current?.endsOn === null;
}

export function priceIn({ currency }: Pick<Billing, 'currency'>) {
  return (amount: number) => formatPrice(amount, currency ?? 'usd');
}
