import type { BillingContext } from './billing-context.ts';

export type PaymentProgress = 'confirming' | 'processing' | 'stopped';

export async function readProgress(
  { stripe }: Pick<BillingContext, 'stripe'>,
  invoice: string,
): Promise<PaymentProgress> {
  const { data } = await stripe.invoicePayments.list({
    invoice,
    expand: ['data.payment.payment_intent'],
  });
  const found = data.map(({ payment: { payment_intent: intent } }) =>
    typeof intent === 'object' ? intent.status : undefined,
  );
  if (found.includes('processing')) {
    return 'processing';
  }
  return found.includes('requires_action') ? 'confirming' : 'stopped';
}
