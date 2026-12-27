import type { NewPayment } from '@swift-wing/database';
import { monthAfter, monthOf } from '@swift-wing/shared';
import type Stripe from 'stripe';
import { readId } from './create-stripe.ts';
import { findPlanByPrice } from './plans.ts';
import type { Plan, Plans } from './plans.ts';

const microsPerCredit = 1000;
const creditsPerPack = 1000;

type Line = Stripe.InvoiceLineItem;

function startOf(month: string) {
  return Date.parse(`${month}T00:00:00Z`) / 1000;
}

export function shareOfMonth(start: number, end: number) {
  const month = monthOf(new Date(start * 1000));
  const length = startOf(monthAfter(month)) - startOf(month);
  return Math.min(1, Math.max(0, (end - start) / length));
}

export function creditsOfShare(credits: number, share: number) {
  return Math.max(0, Math.floor(Number((credits * share).toFixed(6))));
}

function readPrice(line: Line) {
  return readId(line.pricing?.price_details?.price);
}

function findPlanLine(invoice: Stripe.Invoice, plans: Plans) {
  const charged = invoice.lines.data
    .filter(({ amount }) => amount >= 0)
    .toSorted((one, other) => other.period.start - one.period.start || other.amount - one.amount);
  for (const line of charged) {
    const plan = findPlanByPrice(plans, readPrice(line) ?? '');
    if (plan !== undefined) {
      return { line, plan };
    }
  }
  const prices = charged.map((line) => readPrice(line)).join(', ');
  throw new Error(`Invoice ${invoice.id} has a price that is not in STRIPE_PLANS: ${prices}`);
}

function findPreviousPlan(
  { invoice, plans, saved }: ReadPayment,
  month: string,
): Pick<Plan, 'monthlyCredits' | 'name'> | undefined {
  const latest = saved.findLast((payment) => payment.kind !== 'credits' && payment.month === month);
  const credited = invoice.lines.data.find(({ amount }) => amount < 0);
  return (
    plans.plans.find(({ key }) => key === latest?.planKey) ??
    (credited === undefined ? undefined : findPlanByPrice(plans, readPrice(credited) ?? ''))
  );
}

type ReadPayment = {
  invoice: Stripe.Invoice;
  plans: Plans;
  saved: readonly NewPayment[];
};

function describePlanPayment(request: ReadPayment) {
  const { invoice, plans } = request;
  const { line, plan } = findPlanLine(invoice, plans);
  const month = monthOf(new Date(line.period.start * 1000));
  const share = shareOfMonth(line.period.start, line.period.end);
  const base = { month, planKey: plan.key, planName: plan.name };
  if (invoice.billing_reason === 'subscription_update') {
    const previous = findPreviousPlan(request, month);
    const added = plan.monthlyCredits - (previous?.monthlyCredits ?? 0);
    return {
      ...base,
      kind: 'plan_change' as const,
      previousPlanName: previous?.name ?? null,
      credits: creditsOfShare(added, share),
    };
  }
  return {
    ...base,
    kind: share === 1 ? ('plan' as const) : ('plan_start' as const),
    credits: creditsOfShare(plan.monthlyCredits, share),
  };
}

export function countPacks({ invoice, plans }: Pick<ReadPayment, 'invoice' | 'plans'>) {
  const creditPrices = new Set([
    plans.creditPriceWithoutPlanId,
    ...plans.plans.map(({ creditPriceId }) => creditPriceId),
  ]);
  return invoice.lines.data
    .filter((line) => creditPrices.has(readPrice(line) ?? ''))
    .reduce((total, { quantity }) => total + (quantity ?? 0), 0);
}

function describeCreditPayment(request: ReadPayment) {
  const packs = countPacks(request);
  return packs === 0
    ? undefined
    : {
        kind: 'credits' as const,
        month: null,
        planKey: null,
        planName: null,
        credits: packs * creditsPerPack,
      };
}

export function readPayment(request: ReadPayment): NewPayment | undefined {
  const { invoice } = request;
  const described =
    invoice.parent?.type === 'subscription_details'
      ? describePlanPayment(request)
      : describeCreditPayment(request);
  if (described === undefined) {
    return undefined;
  }
  const { credits, ...payment } = described;
  return {
    ...payment,
    stripeInvoiceId: invoice.id,
    creditMicros: credits * microsPerCredit,
    amountPaid: invoice.amount_paid,
    currency: invoice.currency,
    paidAt: new Date((invoice.status_transitions.paid_at ?? invoice.created) * 1000),
  };
}
