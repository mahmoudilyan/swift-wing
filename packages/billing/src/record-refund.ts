import { reversePayment } from '@swift-wing/database';
import type { SyncContext } from './billing-context.ts';
import { readId } from './create-stripe.ts';
import { syncBilling } from './sync-billing.ts';

export async function recordRefund(
  context: SyncContext,
  { chargeId, isLost }: { chargeId: string; isLost: boolean },
): Promise<void> {
  const { database, log, stripe } = context;
  const charge = await stripe.charges.retrieve(chargeId);
  const customerId = readId(charge.customer);
  const intentId = readId(charge.payment_intent);
  if (customerId === null || intentId === null) {
    return;
  }
  await syncBilling(context, customerId);
  const { data } = await stripe.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: intentId },
  });
  if (data.length === 0) {
    log('error', 'A refund belongs to no invoice, so no credits were taken back', {
      charge: chargeId,
      customer: customerId,
    });
  }
  const amountRefunded = isLost ? charge.amount : charge.amount_refunded;
  for (const { invoice } of data) {
    const stripeInvoiceId = readId(invoice);
    if (stripeInvoiceId !== null) {
      await reversePayment(database, { stripeInvoiceId, amountRefunded });
    }
  }
}
