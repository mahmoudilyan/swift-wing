import { and, eq, exists, gt, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  audienceMembers,
  audienceSyncs,
  audienceTargets,
  doNotContact,
  doNotContactPhones,
} from '../schema/index.ts';
import { removeUnseenMembers, whilePlanning } from './audience-members.ts';

type Reader = Pick<Database, 'select'>;
type RemovalPlan = { targetId: string; planId: string };

const checkEveryMs = 23 * 3_600_000;
const optOutMargin = sql`interval '1 minute'`;

export function hasNewOptOuts(database: Reader) {
  const entries = [doNotContact, doNotContactPhones].map((table) =>
    exists(
      database
        .select({ entryId: table.entryId })
        .from(table)
        .where(
          and(
            eq(table.workspaceId, audienceTargets.workspaceId),
            gt(table.createdAt, sql`${audienceTargets.listReadAt} - ${optOutMargin}`),
          ),
        ),
    ),
  );
  return or(...entries);
}

function hasInterruptedSync(database: Reader) {
  return exists(
    database
      .select({ id: audienceSyncs.id })
      .from(audienceSyncs)
      .where(
        and(
          eq(audienceSyncs.targetId, audienceTargets.id),
          eq(audienceSyncs.status, 'running'),
          isNotNull(audienceSyncs.planId),
        ),
      ),
  );
}

function hasPeople(database: Reader) {
  return and(
    isNotNull(audienceTargets.externalAudienceId),
    exists(
      database
        .select({ id: audienceMembers.id })
        .from(audienceMembers)
        .where(eq(audienceMembers.targetId, audienceTargets.id)),
    ),
  );
}

export function areRemovalsDue(
  database: Reader,
  { at, isSignedOut }: { at: Date; isSignedOut: boolean },
) {
  return and(
    hasPeople(database),
    or(
      lte(audienceTargets.listReadAt, new Date(at.getTime() - checkEveryMs)),
      hasNewOptOuts(database),
      isSignedOut
        ? isNull(audienceTargets.removalPlanId)
        : or(isNotNull(audienceTargets.removalPlanId), hasInterruptedSync(database)),
    ),
  );
}

export async function needsRemovals(
  database: Reader,
  { targetId, ...moment }: { targetId: string; at: Date; isSignedOut: boolean },
): Promise<boolean> {
  const due = await database
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .where(and(eq(audienceTargets.id, targetId), areRemovalsDue(database, moment)));
  return due.length > 0;
}

export function startRemovalPlan(
  database: Pick<Database, 'transaction'>,
  targetId: string,
): Promise<string | undefined> {
  return database.transaction(async (transaction) => {
    const [started] = await transaction
      .update(audienceTargets)
      .set({ removalPlanId: sql`uuidv7()` })
      .where(and(eq(audienceTargets.id, targetId), isNull(audienceTargets.removedAt)))
      .returning({ planId: audienceTargets.removalPlanId });
    await transaction
      .update(audienceSyncs)
      .set({ planId: null })
      .where(and(eq(audienceSyncs.targetId, targetId), eq(audienceSyncs.status, 'running')));
    return started?.planId ?? undefined;
  });
}

export function saveRemovalPlan(
  database: Pick<Database, 'transaction'>,
  { listReadAt, ...plan }: RemovalPlan & { listReadAt: Date },
): Promise<boolean> {
  return whilePlanning(database, { ...plan, syncId: null }, async (transaction) => {
    await removeUnseenMembers(transaction, plan);
    await transaction
      .update(audienceTargets)
      .set({ listReadAt })
      .where(eq(audienceTargets.id, plan.targetId));
  });
}

export async function finishRemovals(
  database: Pick<Database, 'update'>,
  { targetId, planId }: RemovalPlan,
): Promise<void> {
  await database
    .update(audienceTargets)
    .set({ removalPlanId: null })
    .where(and(eq(audienceTargets.id, targetId), eq(audienceTargets.removalPlanId, planId)));
}
