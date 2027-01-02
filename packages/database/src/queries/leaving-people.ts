import type { Platform } from '@swift-wing/shared';
import { and, count, eq, isNull } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { audienceMembers, audiences, audienceTargets } from '../schema/index.ts';

type Reader = Pick<Database, 'select'>;

export function countLeaving(database: Reader, condition: SQL | undefined) {
  return database
    .select({ targetId: audienceMembers.targetId, count: count() })
    .from(audienceMembers)
    .innerJoin(audienceTargets, eq(audienceTargets.id, audienceMembers.targetId))
    .innerJoin(audiences, eq(audiences.id, audienceTargets.audienceId))
    .where(and(condition, eq(audienceMembers.state, 'pending_remove')))
    .groupBy(audienceMembers.targetId);
}

export async function countLeavingOn(
  database: Reader,
  {
    workspaceId,
    platform,
    externalAccountId,
  }: { workspaceId: string; platform: Platform; externalAccountId: string },
): Promise<number> {
  const leaving = await countLeaving(
    database,
    and(
      eq(audienceTargets.workspaceId, workspaceId),
      eq(audienceTargets.platform, platform),
      eq(audienceTargets.externalAccountId, externalAccountId),
      isNull(audienceTargets.removedAt),
      isNull(audiences.deletedAt),
    ),
  );
  return leaving.reduce((total, target) => total + target.count, 0);
}
