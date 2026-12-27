import { listAccountsToSync, postponeSync } from '@swift-wing/database';
import { monthOf } from '@swift-wing/shared';
import type { SyncContext } from './billing-context.ts';
import { describeFailure } from './log.ts';
import { syncBilling } from './sync-billing.ts';

const hourMs = 60 * 60_000;

export async function syncStaleBilling(
  context: SyncContext,
  { limit }: { limit: number },
): Promise<void> {
  const { database, log, now } = context;
  const at = now();
  const customers = await listAccountsToSync(database, {
    month: monthOf(at),
    syncedBefore: new Date(at.getTime() - 24 * hourMs),
    unpaidSyncedBefore: new Date(at.getTime() - hourMs),
    limit,
  });
  for (const stripeCustomerId of customers) {
    try {
      await syncBilling(context, stripeCustomerId);
    } catch (error) {
      log('error', 'A billing account could not be compared with Stripe', {
        customer: stripeCustomerId,
        reason: describeFailure(error),
      });
      await postponeSync(database, { stripeCustomerId, at });
    }
  }
}
