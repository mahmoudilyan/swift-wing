import { processEvent } from '@swift-wing/billing';
import type { SyncContext } from '@swift-wing/billing';
import { claimOpenStripeEvents } from '@swift-wing/database';
import type { StripeEvent } from '@swift-wing/database';
import { describeFailure } from '../client/log.ts';

const minuteMs = 60_000;
const mostEvents = 50;
const parallelCustomers = 5;

async function processInOrder(context: SyncContext, events: readonly StripeEvent[]) {
  for (const event of events) {
    try {
      await processEvent(context, event);
    } catch (error) {
      context.log('error', 'A Stripe event failed again', {
        event: event.id,
        type: event.type,
        reason: describeFailure(error),
      });
    }
  }
}

export async function processStripeEvents(context: SyncContext): Promise<void> {
  const events = await claimOpenStripeEvents(context.database, {
    receivedBefore: new Date(context.now().getTime() - minuteMs),
    limit: mostEvents,
  });
  const waiting = [...Map.groupBy(events, ({ customerId }) => customerId).values()];
  await Promise.all(
    Array.from({ length: parallelCustomers }, async () => {
      for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
        await processInOrder(context, next);
      }
    }),
  );
}
