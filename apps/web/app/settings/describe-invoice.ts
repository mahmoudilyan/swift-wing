import type { BillingInvoice } from '@swift-wing/shared';
import { formatPrice } from '@swift-wing/shared';
import { formatCount } from '../format-count.ts';
import { formatFullDay, formatMonth } from '../format-day.ts';

const refunds: Record<BillingInvoice['refunded'], string> = {
  none: '',
  partly: ', partly refunded',
  fully: ', refunded',
};

function describeUse({ credits, kind, month, planName, previousPlanName }: BillingInvoice) {
  if (kind === 'credits' || month === null) {
    return formatCount(credits, 'more credit');
  }
  const plan =
    kind === 'plan_change' && previousPlanName !== null
      ? `${previousPlanName} to ${planName ?? 'another plan'}`
      : (planName ?? 'Plan');
  return `${plan}, ${formatMonth(month)}`;
}

export function describeInvoice(invoice: BillingInvoice) {
  const { amountPaid, currency, id, paidAt, refunded } = invoice;
  return {
    id,
    date: formatFullDay(paidAt),
    use: `${describeUse(invoice)}${refunds[refunded]}`,
    paid: formatPrice(amountPaid, currency, { showsCents: true }),
    address: `/settings/plan/invoices/${id}`,
  };
}
