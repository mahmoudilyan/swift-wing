import type { Billing } from '@swift-wing/shared';
import { z } from 'zod';
import { formatDay, formatMonth } from '../format-day.ts';

const doneSchema = z.enum([
  'credits-1000',
  'credits-5000',
  'credits-10000',
  'invoice-failed',
  'kept',
  'plan',
  'processing',
]);

export type Done = z.output<typeof doneSchema>;

export function readDone(searchParams: URLSearchParams) {
  return doneSchema.safeParse(searchParams.get('done')).data ?? null;
}

const resumes = 'Paused runs carry on by themselves.';

export type BillingNotice = { title: string; text?: string; isFailure?: boolean };

const onItsWay: BillingNotice = {
  title: 'Your payment is on its way',
  text: 'The credits arrive when it clears.',
};

const fixedNotices: Record<Exclude<Done, 'kept' | 'plan'>, BillingNotice> = {
  'credits-1000': { title: '1,000 credits added', text: resumes },
  'credits-5000': { title: '5,000 credits added', text: resumes },
  'credits-10000': { title: '10,000 credits added', text: resumes },
  'invoice-failed': {
    title: 'We could not open this invoice',
    text: 'Try again in a moment.',
    isFailure: true,
  },
  processing: onItsWay,
};

function describePlanChange({ current, renewsOn }: Billing): BillingNotice {
  if (current === null) {
    return { title: 'Your plan was changed' };
  }
  return current.nextPlanName === null
    ? { title: `You are on ${current.name}`, text: resumes }
    : { title: `${current.nextPlanName} starts on ${formatDay(renewsOn)}` };
}

export function describeDone(done: Done, billing: Billing): BillingNotice {
  switch (done) {
    case 'plan':
      return describePlanChange(billing);
    case 'kept':
      return { title: `You keep ${billing.current?.name ?? 'your plan'}` };
    default:
      return fixedNotices[done];
  }
}

export type PaymentProblem = BillingNotice & { action?: string };

export function describePaymentProblem(billing: Billing): PaymentProblem | null {
  const { checkout, current, month, status } = billing;
  if (status === 'payment_due') {
    const owner = current === null ? 'Your' : `${current.name}'s`;
    return {
      title: 'Your last payment did not go through',
      text: `${owner} ${formatMonth(month)} credits arrive once it does.`,
      action: 'Fix payment',
      isFailure: true,
    };
  }
  if (status === 'needs_confirming') {
    return { title: 'Your payment needs confirming', action: 'Confirm payment' };
  }
  return checkout?.state === 'processing' ? onItsWay : null;
}
