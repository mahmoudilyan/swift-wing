import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import {
  audienceMembers,
  audiences,
  audienceSyncs,
  audienceTargets,
  syncFailure,
  syncKind,
} from '../schema/index.ts';
import type { platform } from '../schema/index.ts';

export type SyncKind = (typeof syncKind.enumValues)[number];
export type SyncFailure = (typeof syncFailure.enumValues)[number];
export type PlatformName = (typeof platform.enumValues)[number];

export function isKeptTarget() {
  return or(
    isNull(audienceTargets.removedAt),
    and(isNull(audienceTargets.goneAt), isNotNull(audienceTargets.removeFailure)),
  );
}

const kindsByWeight = ['change', 'daily', 'manual', 'repair', 'first'] as const;

export function raiseRevision(kind: SyncKind) {
  const weights = sql`${sql.param([...kindsByWeight])}::audience_sync_kind[]`;
  const wanted = sql`${kind}::audience_sync_kind`;
  return {
    requestedRevision: sql`${audienceTargets.requestedRevision} + 1`,
    requestedKind: sql`case
      when ${audienceTargets.requestedRevision} > ${audienceTargets.syncedRevision}
        and array_position(${weights}, ${audienceTargets.requestedKind}) > array_position(${weights}, ${wanted})
      then ${audienceTargets.requestedKind} else ${wanted} end`,
  };
}

const startedOver = {
  externalAudienceId: null,
  externalName: null,
  makeStartedAt: null,
  status: 'making' as const,
  failure: null,
  leadCount: 0,
  usableCount: 0,
  leftOut: [],
  tickNeeds: [],
  needsCountedAt: null,
  matchedCount: null,
  isMatchedExact: null,
  waitingSince: null,
  listReadAt: null,
  lastSyncedAt: null,
  removalPlanId: null,
};

async function startOver(
  transaction: Transaction,
  { targetIds, externalAccountId }: { targetIds: readonly string[]; externalAccountId: string },
) {
  if (targetIds.length === 0) {
    return;
  }
  await transaction
    .update(audienceTargets)
    .set({ ...startedOver, externalAccountId, ...raiseRevision('first') })
    .where(inArray(audienceTargets.id, [...targetIds]));
  await transaction
    .update(audienceSyncs)
    .set({ status: 'failed', failure: 'signed_out', finishedAt: sql`clock_timestamp()` })
    .where(
      and(inArray(audienceSyncs.targetId, [...targetIds]), eq(audienceSyncs.status, 'running')),
    );
  await transaction
    .delete(audienceMembers)
    .where(inArray(audienceMembers.targetId, [...targetIds]));
}

export async function connectTargets(
  transaction: Transaction,
  {
    workspaceId,
    platform: name,
    externalAccountId,
  }: { workspaceId: string; platform: PlatformName; externalAccountId: string },
): Promise<string[]> {
  const targets = await transaction
    .select({ id: audienceTargets.id, externalAccountId: audienceTargets.externalAccountId })
    .from(audienceTargets)
    .innerJoin(audiences, eq(audiences.id, audienceTargets.audienceId))
    .where(
      and(
        eq(audienceTargets.workspaceId, workspaceId),
        eq(audienceTargets.platform, name),
        isNull(audienceTargets.removedAt),
        isNull(audiences.deletedAt),
      ),
    )
    .orderBy(asc(audienceTargets.id))
    .for('no key update', { of: audienceTargets });
  const moved = targets.filter((target) => target.externalAccountId !== externalAccountId);
  const kept = targets.filter((target) => target.externalAccountId === externalAccountId);
  await startOver(transaction, { targetIds: moved.map(({ id }) => id), externalAccountId });
  if (kept.length > 0) {
    await transaction
      .update(audienceTargets)
      .set(raiseRevision('manual'))
      .where(
        inArray(
          audienceTargets.id,
          kept.map(({ id }) => id),
        ),
      );
  }
  return targets.map(({ id }) => id);
}
