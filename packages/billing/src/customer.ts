import { createBillingAccount, findBillingAccount } from '@swift-wing/database';
import type { BillingContext, Buyer } from './billing-context.ts';
import { reachStripe } from './create-stripe.ts';

export async function ensureCustomer(
  { database, stripe }: BillingContext,
  { findEmail, name, workspaceId }: Buyer,
): Promise<string> {
  const account = await findBillingAccount(database, workspaceId);
  if (account !== undefined) {
    return account.stripeCustomerId;
  }
  const email = await findEmail();
  const { id } = await reachStripe(() =>
    stripe.customers.create(
      { name, metadata: { workspaceId }, ...(email === null ? {} : { email }) },
      { idempotencyKey: `customer-${workspaceId}` },
    ),
  );
  const { stripeCustomerId } = await createBillingAccount(database, {
    workspaceId,
    stripeCustomerId: id,
  });
  return stripeCustomerId;
}
