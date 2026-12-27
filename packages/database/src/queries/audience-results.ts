import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { audienceMembers, audienceSyncs, audienceTargets } from '../schema/index.ts';
import { resendMembers } from './audience-members.ts';
import { raiseRevision } from './audience-targets.ts';
import type { SyncFailure } from './audience-targets.ts';

type Reader = Pick<Database, 'select'>;

export async function listRequestIds(database: Reader, targetId: string): Promise<string[]> {
  const [found] = await database
    .select({ requestIds: audienceSyncs.externalRequestIds })
    .from(audienceSyncs)
    .where(
      and(
        eq(audienceSyncs.targetId, targetId),
        sql`cardinality(${audienceSyncs.externalRequestIds}) > 0`,
      ),
    )
    .orderBy(desc(audienceSyncs.id))
    .limit(1);
  return found?.requestIds ?? [];
}

export type AudienceAnswer = {
  targetId: string;
  waitingSince: Date;
  status: 'ready' | 'too_small';
  matchedCount: number;
  isExact: boolean;
};

function isStillWaiting({
  targetId,
  waitingSince,
}: Pick<AudienceAnswer, 'targetId' | 'waitingSince'>) {
  return and(
    eq(audienceTargets.id, targetId),
    eq(audienceTargets.waitingSince, waitingSince),
    isNull(audienceTargets.removedAt),
  );
}

export async function saveAudienceAnswer(
  database: Pick<Database, 'update'>,
  { status, matchedCount, isExact, ...answer }: AudienceAnswer,
): Promise<boolean> {
  const { rowCount } = await database
    .update(audienceTargets)
    .set({
      status: sql`(case when ${audienceTargets.status} = 'failed' then 'failed' else ${status} end)::audience_target_status`,
      matchedCount: sql`least(${matchedCount}::integer, ${audienceTargets.leadCount})`,
      isMatchedExact: isExact,
      waitingSince: null,
    })
    .where(isStillWaiting(answer));
  return rowCount === 1;
}

export async function refuseAudience(
  database: Pick<Database, 'update'>,
  { failure, ...answer }: { targetId: string; waitingSince: Date; failure: SyncFailure },
): Promise<boolean> {
  const { rowCount } = await database
    .update(audienceTargets)
    .set({ status: 'failed', failure, waitingSince: null })
    .where(isStillWaiting(answer));
  return rowCount === 1;
}

export function repairAudience(
  database: Database,
  { targetId, waitingSince }: { targetId: string; waitingSince: Date },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const { rowCount } = await transaction
      .update(audienceTargets)
      .set({ ...raiseRevision('repair'), waitingSince: null })
      .where(isStillWaiting({ targetId, waitingSince }));
    if (rowCount !== 1) {
      return false;
    }
    await resendMembers(transaction, targetId);
    return true;
  });
}

export function markTargetGone(
  database: Database,
  { targetId, at }: { targetId: string; at: Date },
): Promise<void> {
  return database.transaction(async (transaction) => {
    await transaction
      .update(audienceTargets)
      .set({ goneAt: at, removeFailure: null, externalAudienceId: null, waitingSince: null })
      .where(eq(audienceTargets.id, targetId));
    await transaction.delete(audienceMembers).where(eq(audienceMembers.targetId, targetId));
  });
}

export async function saveRemoveFailure(
  database: Pick<Database, 'update'>,
  { targetId, failure }: { targetId: string; failure: SyncFailure },
): Promise<void> {
  await database
    .update(audienceTargets)
    .set({ removeFailure: failure })
    .where(and(eq(audienceTargets.id, targetId), isNull(audienceTargets.goneAt)));
}

export async function endRunningSync(
  database: Pick<Database, 'update'>,
  { targetId }: { targetId: string },
): Promise<void> {
  await database
    .update(audienceSyncs)
    .set({ status: 'finished', finishedAt: sql`clock_timestamp()` })
    .where(and(eq(audienceSyncs.targetId, targetId), eq(audienceSyncs.status, 'running')));
}
