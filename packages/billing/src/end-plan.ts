import { findBillingAccount } from '@swift-wing/database';
import type { BillingContext, SyncContext } from './billing-context.ts';
import { isRefusedByStripe, reachStripe } from './create-stripe.ts';
import { expireOpenPlanSessions } from './open-checkout.ts';
import { clearedEnd, isLive } from './read-account.ts';
import { syncBilling } from './sync-billing.ts';

const endedWithWorkspace = 'ended_with_workspace';

async function findPlan({ database }: Pick<SyncContext, 'database'>, workspaceId: string) {
  const account = await findBillingAccount(database, workspaceId);
  const subscriptionId = account?.stripeSubscriptionId ?? null;
  return account === undefined || subscriptionId === null || !isLive(account.subscriptionStatus)
    ? undefined
    : { customer: account.stripeCustomerId, subscriptionId };
}

export async function endPlanWithWorkspace(
  context: BillingContext,
  workspaceId: string,
): Promise<void> {
  const { stripe } = context;
  const account = await findBillingAccount(context.database, workspaceId);
  if (account === undefined) {
    return;
  }
  await reachStripe(async () => {
    await expireOpenPlanSessions(context, account.stripeCustomerId);
    await syncBilling(context, account.stripeCustomerId);
    const plan = await findPlan(context, workspaceId);
    if (plan === undefined) {
      return;
    }
    const subscription = await stripe.subscriptions.retrieve(plan.subscriptionId);
    if (subscription.cancel_at === null && !subscription.cancel_at_period_end) {
      await stripe.subscriptions.update(plan.subscriptionId, {
        cancel_at_period_end: true,
        metadata: { [endedWithWorkspace]: 'true' },
      });
      await syncBilling(context, plan.customer);
    }
  });
}

export async function restorePlanWithWorkspace(
  context: BillingContext,
  workspaceId: string,
): Promise<void> {
  const { stripe } = context;
  const plan = await findPlan(context, workspaceId);
  if (plan === undefined) {
    return;
  }
  await reachStripe(async () => {
    const subscription = await stripe.subscriptions.retrieve(plan.subscriptionId);
    if (subscription.metadata[endedWithWorkspace] === 'true' && isLive(subscription.status)) {
      await stripe.subscriptions.update(plan.subscriptionId, {
        ...clearedEnd(subscription),
        metadata: { [endedWithWorkspace]: '' },
      });
    }
    await syncBilling(context, plan.customer);
  });
}

export async function endPlanNow({ stripe }: Pick<SyncContext, 'stripe'>, customer: string) {
  for await (const { id, status } of stripe.subscriptions.list({
    customer,
    status: 'all',
    limit: 100,
  })) {
    if (isLive(status)) {
      try {
        await stripe.subscriptions.cancel(id);
      } catch (error) {
        if (!isRefusedByStripe(error)) {
          throw error;
        }
      }
    }
  }
}
