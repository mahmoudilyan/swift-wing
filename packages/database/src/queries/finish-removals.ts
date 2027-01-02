import { and, eq } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Database, Transaction } from '../create-database.ts';
import { audienceMembers, audienceTargets } from '../schema/index.ts';
import { describeResult } from './audience-syncs.ts';
import type { SyncFailure } from './audience-targets.ts';

type RemovalPlan = { targetId: string; planId: string };
type Target = typeof audienceTargets.$inferSelect;
type Change = PgUpdateSetSource<typeof audienceTargets>;

function whilePlanned(
  database: Pick<Database, 'transaction'>,
  { targetId, planId }: RemovalPlan,
  choose: (transaction: Transaction, target: Target) => Promise<Change>,
): Promise<void> {
  return database.transaction(async (transaction) => {
    const [target] = await transaction
      .select()
      .from(audienceTargets)
      .where(and(eq(audienceTargets.id, targetId), eq(audienceTargets.removalPlanId, planId)))
      .for('no key update');
    if (target !== undefined) {
      await transaction
        .update(audienceTargets)
        .set(await choose(transaction, target))
        .where(eq(audienceTargets.id, targetId));
    }
  });
}

export function finishRemovals(
  database: Pick<Database, 'transaction'>,
  { minimumPeople, ...plan }: RemovalPlan & { minimumPeople: number | undefined },
): Promise<void> {
  return whilePlanned(database, plan, async (transaction, target) => {
    const stillThere = await transaction
      .select({ id: audienceMembers.id })
      .from(audienceMembers)
      .where(
        and(
          eq(audienceMembers.targetId, plan.targetId),
          eq(audienceMembers.state, 'pending_remove'),
        ),
      )
      .limit(1);
    return stillThere.length > 0
      ? { removalPlanId: null, status: 'failed', failure: 'refused' }
      : {
          ...describeResult(target, { isSent: false, minimumPeople }),
          removalPlanId: null,
          failure: null,
        };
  });
}

export function failRemovals(
  database: Pick<Database, 'transaction'>,
  { failure, ...plan }: RemovalPlan & { failure: SyncFailure },
): Promise<void> {
  return whilePlanned(database, plan, () => Promise.resolve({ status: 'failed', failure }));
}
