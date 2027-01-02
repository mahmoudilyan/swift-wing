import type { Platform } from '@swift-wing/shared';
import { and, count, eq, isNotNull } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { audienceMembers, audienceTargets } from '../schema/index.ts';

type Reader = Pick<Database, 'select'>;

export function countLeaving(database: Reader, condition: SQL | undefined) {
  return database
    .select({ targetId: audienceMembers.targetId, count: count() })
    .from(audienceMembers)
    .innerJoin(audienceTargets, eq(audienceTargets.id, audienceMembers.targetId))
    .where(and(condition, eq(audienceMembers.state, 'pending_remove')))
    .groupBy(audienceMembers.targetId);
}

export async function countStaying(
  database: Reader,
  {
    workspaceId,
    platform,
    externalAccountId,
  }: { workspaceId: string; platform: Platform; externalAccountId: string },
): Promise<{ stayingCount: number; leavingCount: number }> {
  const isThere = and(
    eq(audienceTargets.workspaceId, workspaceId),
    eq(audienceTargets.platform, platform),
    eq(audienceTargets.externalAccountId, externalAccountId),
    isNotNull(audienceTargets.externalAudienceId),
  );
  const [[staying], leaving] = await Promise.all([
    database.select({ count: count() }).from(audienceTargets).where(isThere),
    countLeaving(database, isThere),
  ]);
  return {
    stayingCount: staying?.count ?? 0,
    leavingCount: leaving.reduce((total, target) => total + target.count, 0),
  };
}
