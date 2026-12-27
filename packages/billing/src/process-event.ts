import { finishStripeEvent } from '@swift-wing/database';
import type { StripeEvent } from '@swift-wing/database';
import type Stripe from 'stripe';
import { z } from 'zod';
import type { SyncContext } from './billing-context.ts';
import { readId } from './create-stripe.ts';
import { clearedEnd } from './read-account.ts';
import { recordRefund } from './record-refund.ts';
import { syncBilling } from './sync-billing.ts';

const syncTypes: readonly string[] = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.pending_update_applied',
  'customer.subscription.pending_update_expired',
  'invoice.created',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.payment_action_required',
  'invoice.voided',
  'customer.updated',
  'payment_method.attached',
];

const alarmTypes: readonly string[] = [
  'charge.dispute.created',
  'invoice.finalization_failed',
  'radar.early_fraud_warning.created',
];

const objectSchema = z.object({
  id: z.string().optional(),
  object: z.string(),
  customer: z.union([z.string(), z.object({ id: z.string() })]).nullish(),
});

export function describeEvent(event: Stripe.Event): StripeEvent {
  const object = objectSchema.parse(event.data.object);
  return {
    id: event.id,
    type: event.type,
    objectId: object.id ?? event.id,
    customerId: object.object === 'customer' ? (object.id ?? null) : readId(object.customer),
  };
}

async function recordDispute(context: SyncContext, disputeId: string) {
  const { charge, status } = await context.stripe.disputes.retrieve(disputeId);
  const chargeId = readId(charge);
  if (status === 'lost' && chargeId !== null) {
    await recordRefund(context, { chargeId, isLost: true });
  }
}

async function keepUpgradedPlan({ stripe }: SyncContext, subscriptionId: string) {
  const change = clearedEnd(await stripe.subscriptions.retrieve(subscriptionId));
  if (Object.keys(change).length > 0) {
    await stripe.subscriptions.update(subscriptionId, change);
  }
}

async function doWork(context: SyncContext, { customerId, objectId, type }: StripeEvent) {
  if (type === 'charge.refunded') {
    await recordRefund(context, { chargeId: objectId, isLost: false });
  } else if (type === 'charge.dispute.closed') {
    await recordDispute(context, objectId);
  } else if (alarmTypes.includes(type)) {
    context.log('error', 'Stripe reports something an operator has to look at', {
      customer: customerId,
      object: objectId,
      type,
    });
  } else if (syncTypes.includes(type) && customerId !== null) {
    if (type === 'customer.subscription.pending_update_applied') {
      await keepUpgradedPlan(context, objectId);
    }
    await syncBilling(context, customerId);
  }
}

export async function processEvent(context: SyncContext, event: StripeEvent): Promise<void> {
  await doWork(context, event);
  await finishStripeEvent(context.database, { id: event.id, at: context.now() });
}
