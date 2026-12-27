import type { BillingContext } from './billing-context.ts';
import { BillingError } from './billing-error.ts';
import { readId, readStripeError } from './create-stripe.ts';
import { describeFailure } from './log.ts';
import { syncBilling } from './sync-billing.ts';

export async function syncAfterPayment(context: BillingContext, customer: string) {
  try {
    await syncBilling(context, customer);
  } catch (error) {
    context.log('error', 'A payment was not saved yet. The webhook or the hourly job repeats it', {
      customer,
      reason: describeFailure(error),
    });
  }
}

export async function sendPayment<Answer>(
  context: BillingContext,
  customer: string,
  pay: () => Promise<Answer>,
): Promise<Answer> {
  try {
    return await pay();
  } catch (error) {
    if (readStripeError(error)?.kind === 'uncertain') {
      await syncAfterPayment(context, customer);
      throw new BillingError('payment_uncertain', error);
    }
    throw error;
  }
}

export async function isWaitingForBank(
  { stripe }: Pick<BillingContext, 'stripe'>,
  invoice: string,
): Promise<boolean> {
  const { data } = await stripe.invoicePayments.list({
    invoice,
    expand: ['data.payment.payment_intent'],
  });
  return data.some(({ payment: { payment_intent: intent } }) =>
    typeof intent === 'object' ? intent.status === 'requires_action' : false,
  );
}

export async function findPaymentPage({ stripe }: Pick<BillingContext, 'stripe'>, invoice: string) {
  const { hosted_invoice_url: url } = await stripe.invoices.retrieve(invoice);
  if (typeof url !== 'string') {
    throw new BillingError('billing_unreachable');
  }
  return url;
}

export async function cancelInvoice(
  { log, stripe }: Pick<BillingContext, 'log' | 'stripe'>,
  invoice: Parameters<typeof readId>[0],
) {
  const id = readId(invoice);
  if (id === null) {
    return;
  }
  try {
    await stripe.invoices.voidInvoice(id);
  } catch (error) {
    log('error', 'A declined invoice was not voided', {
      invoice: id,
      reason: describeFailure(error),
    });
  }
}
