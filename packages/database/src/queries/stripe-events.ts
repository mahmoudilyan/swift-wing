import { and, asc, eq, isNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { stripeEvents } from '../schema/index.ts';

export type StripeEvent = Pick<
  typeof stripeEvents.$inferSelect,
  'customerId' | 'id' | 'objectId' | 'type'
>;

const mostAttempts = 100;

export async function recordStripeEvent(
  database: Pick<Database, 'insert'>,
  event: StripeEvent,
): Promise<boolean> {
  const { rowCount } = await database.insert(stripeEvents).values(event).onConflictDoNothing();
  return rowCount === 1;
}

export async function finishStripeEvent(
  database: Pick<Database, 'update'>,
  { id, at }: { id: string; at: Date },
): Promise<void> {
  await database.update(stripeEvents).set({ processedAt: at }).where(eq(stripeEvents.id, id));
}

export async function claimOpenStripeEvents(
  database: Pick<Database, 'select' | 'update'>,
  { receivedBefore, limit }: { receivedBefore: Date; limit: number },
): Promise<StripeEvent[]> {
  const open = await database
    .select({ id: stripeEvents.id })
    .from(stripeEvents)
    .where(
      and(
        isNull(stripeEvents.processedAt),
        lt(stripeEvents.receivedAt, receivedBefore),
        lt(stripeEvents.attemptCount, mostAttempts),
      ),
    )
    .orderBy(asc(stripeEvents.receivedAt), asc(stripeEvents.id))
    .limit(limit);
  const claimed: StripeEvent[] = [];
  for (const { id } of open) {
    const [event] = await database
      .update(stripeEvents)
      .set({ attemptCount: sql`${stripeEvents.attemptCount} + 1` })
      .where(and(eq(stripeEvents.id, id), isNull(stripeEvents.processedAt)))
      .returning({
        id: stripeEvents.id,
        type: stripeEvents.type,
        objectId: stripeEvents.objectId,
        customerId: stripeEvents.customerId,
      });
    if (event !== undefined) {
      claimed.push(event);
    }
  }
  return claimed;
}

export async function deleteFinishedStripeEvents(
  database: Pick<Database, 'delete'>,
  { processedBefore }: { processedBefore: Date },
): Promise<void> {
  await database.delete(stripeEvents).where(lt(stripeEvents.processedAt, processedBefore));
}
