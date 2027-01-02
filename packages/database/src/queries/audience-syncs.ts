import { isAdPlatform, platformLabels } from '@swift-wing/shared';
import type { LeftOutGroup, Platform } from '@swift-wing/shared';
import { and, eq, exists, gt, or, sql } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { Database, Transaction } from '../create-database.ts';
import {
  audiences,
  audienceSyncs,
  audienceTargets,
  connections,
  doNotContact,
  doNotContactPhones,
  sheets,
  workspaces,
} from '../schema/index.ts';
import { mayRemove } from './audience-permissions.ts';
import { countPlannedMembers, forgetSentMembers, removeUnseenMembers } from './audience-members.ts';
import type { SyncFailure, SyncKind } from './audience-targets.ts';
import { recordNotice } from './notices.ts';

type Reader = Pick<Database, 'select' | 'selectDistinct'>;
export type SyncReference = { targetId: string; syncId: string };

export async function readTarget(database: Reader, targetId: string) {
  const [found] = await database
    .select({
      target: audienceTargets,
      audience: audiences,
      connectionId: connections.id,
      isListDeleted: sql`${audiences.sheetId} is null or ${sheets.deletedAt} is not null`.mapWith(
        Boolean,
      ),
      isWorkspaceDeleted: sql`${workspaces.deletedAt} is not null`.mapWith(Boolean),
    })
    .from(audienceTargets)
    .innerJoin(audiences, eq(audiences.id, audienceTargets.audienceId))
    .innerJoin(workspaces, eq(workspaces.id, audienceTargets.workspaceId))
    .leftJoin(sheets, eq(sheets.id, audiences.sheetId))
    .leftJoin(
      connections,
      and(
        eq(connections.workspaceId, audienceTargets.workspaceId),
        eq(connections.platform, audienceTargets.platform),
        eq(connections.externalAccountId, audienceTargets.externalAccountId),
        eq(connections.status, 'connected'),
      ),
    )
    .where(eq(audienceTargets.id, targetId));
  if (found === undefined) {
    return undefined;
  }
  const { target, audience, ...facts } = found;
  const { platform } = target;
  return isAdPlatform(platform) ? { ...target, platform, audience, ...facts } : undefined;
}

export type TargetRecord = NonNullable<Awaited<ReturnType<typeof readTarget>>>;

export async function readOptOutMark(database: Reader, workspaceId: string): Promise<string> {
  const entries = unionAll(
    database
      .select({ createdAt: doNotContact.createdAt })
      .from(doNotContact)
      .where(eq(doNotContact.workspaceId, workspaceId)),
    database
      .select({ createdAt: doNotContactPhones.createdAt })
      .from(doNotContactPhones)
      .where(eq(doNotContactPhones.workspaceId, workspaceId)),
  ).as('entries');
  const [found] = await database
    .select({
      mark: sql<string>`count(*) || ' ' || coalesce(extract(epoch from max(${entries.createdAt})), 0)`,
    })
    .from(entries);
  return found?.mark ?? '';
}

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

export type SyncStart =
  { status: 'idle' } | { status: 'opt_outs' } | { status: 'sync'; syncId: string; kind: SyncKind };

async function startOptOuts(transaction: Transaction, target: TargetRecord): Promise<SyncStart> {
  if (target.externalAudienceId === null) {
    return { status: 'idle' };
  }
  const waiting = await transaction
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .where(and(eq(audienceTargets.id, target.id), hasNewOptOuts(transaction)));
  return { status: waiting.length > 0 ? 'opt_outs' : 'idle' };
}

async function continueSync(transaction: Transaction, target: TargetRecord): Promise<SyncStart> {
  const revision = target.requestedRevision;
  await changeTarget(transaction, target.id, { requestedKind: 'change' });
  const [running] = await transaction
    .update(audienceSyncs)
    .set({ revision })
    .where(and(eq(audienceSyncs.targetId, target.id), eq(audienceSyncs.status, 'running')))
    .returning({ syncId: audienceSyncs.id, kind: audienceSyncs.kind });
  if (running !== undefined) {
    return { status: 'sync', ...running };
  }
  if (revision <= target.syncedRevision) {
    return { status: 'idle' };
  }
  const [started] = await transaction
    .insert(audienceSyncs)
    .values({
      targetId: target.id,
      kind: target.lastSyncedAt === null ? 'first' : target.requestedKind,
      revision,
      startedAt: sql`clock_timestamp()`,
    })
    .returning({ syncId: audienceSyncs.id, kind: audienceSyncs.kind });
  return started === undefined ? { status: 'idle' } : { status: 'sync', ...started };
}

async function lockTarget(transaction: Transaction, targetId: string) {
  await transaction
    .select({ id: audienceTargets.id })
    .from(audienceTargets)
    .where(eq(audienceTargets.id, targetId))
    .for('no key update');
}

export function beginSync(
  database: Database,
  { targetId, platformsSetUp }: { targetId: string; platformsSetUp: readonly Platform[] },
): Promise<SyncStart> {
  return database.transaction(async (transaction) => {
    await lockTarget(transaction, targetId);
    const target = await readTarget(transaction, targetId);
    if (target === undefined || !(await mayRemove(transaction, target, platformsSetUp))) {
      return { status: 'idle' };
    }
    return target.audience.pausedAt !== null || target.isListDeleted
      ? startOptOuts(transaction, target)
      : continueSync(transaction, target);
  });
}

async function lockRunningSync(
  transaction: Transaction,
  { targetId, syncId, planId }: SyncReference & { planId?: string },
) {
  await lockTarget(transaction, targetId);
  const [sync] = await transaction
    .select()
    .from(audienceSyncs)
    .where(
      and(
        eq(audienceSyncs.id, syncId),
        eq(audienceSyncs.targetId, targetId),
        eq(audienceSyncs.status, 'running'),
        planId === undefined ? undefined : eq(audienceSyncs.planId, planId),
      ),
    )
    .for('no key update');
  return sync;
}

function whileRunning(
  database: Database,
  reference: SyncReference & { planId?: string },
  change: (transaction: Transaction, sync: typeof audienceSyncs.$inferSelect) => Promise<void>,
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const sync = await lockRunningSync(transaction, reference);
    if (sync === undefined) {
      return false;
    }
    await change(transaction, sync);
    return true;
  });
}

async function changeTarget(
  transaction: Transaction,
  targetId: string,
  change: PgUpdateSetSource<typeof audienceTargets>,
) {
  await transaction.update(audienceTargets).set(change).where(eq(audienceTargets.id, targetId));
}

export function startMaking(
  database: Database,
  { at, ...reference }: SyncReference & { at: Date },
): Promise<boolean> {
  return whileRunning(database, reference, (transaction) =>
    changeTarget(transaction, reference.targetId, { makeStartedAt: at }),
  );
}

export function saveExternalAudience(
  database: Database,
  {
    externalAudienceId,
    externalName,
    ...reference
  }: SyncReference & { externalAudienceId: string; externalName: string },
): Promise<boolean> {
  return whileRunning(database, reference, (transaction) =>
    changeTarget(transaction, reference.targetId, { externalAudienceId, externalName }),
  );
}

export function forgetExternalAudience(
  database: Database,
  reference: SyncReference,
): Promise<boolean> {
  return whileRunning(database, reference, async (transaction, { kind }) => {
    await changeTarget(transaction, reference.targetId, {
      externalAudienceId: null,
      externalName: null,
      makeStartedAt: null,
      matchedCount: null,
      isMatchedExact: null,
      waitingSince: null,
    });
    await forgetSentMembers(transaction, reference.targetId);
    if (kind !== 'first') {
      await transaction
        .update(audienceSyncs)
        .set({ kind: 'repair' })
        .where(eq(audienceSyncs.id, reference.syncId));
    }
  });
}

export type FinishedPlan = {
  planId: string;
  leadCount: number;
  leftOut: LeftOutGroup[];
  listReadAt: Date;
};

export function savePlan(
  database: Database,
  { leadCount, leftOut, listReadAt, ...reference }: SyncReference & FinishedPlan,
): Promise<boolean> {
  const { targetId, syncId, planId } = reference;
  return whileRunning(database, reference, async (transaction) => {
    await removeUnseenMembers(transaction, { targetId, planId });
    const { usable, changes } = await countPlannedMembers(transaction, { targetId, planId });
    await changeTarget(transaction, targetId, {
      leadCount,
      usableCount: Math.min(usable, leadCount),
      leftOut,
      listReadAt,
      changeSeenAt: null,
    });
    await transaction
      .update(audienceSyncs)
      .set({
        leftOutCount: leftOut.reduce((total, { count }) => total + count, 0),
        plannedCount: sql`${audienceSyncs.addedCount} + ${audienceSyncs.removedCount} + ${audienceSyncs.refusedCount} + ${changes}`,
      })
      .where(eq(audienceSyncs.id, syncId));
  });
}

export async function markOptOutsRead(
  database: Pick<Database, 'update'>,
  { targetId, listReadAt }: { targetId: string; listReadAt: Date },
): Promise<void> {
  await database
    .update(audienceTargets)
    .set({ listReadAt })
    .where(eq(audienceTargets.id, targetId));
}

export async function readClock(database: Pick<Database, 'execute'>): Promise<Date> {
  const { rows } = await database.execute<{ at: string }>(
    sql`select to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at`,
  );
  const [row] = rows;
  if (row === undefined) {
    throw new Error('Postgres gave no time');
  }
  return new Date(row.at);
}

function describeResult(
  { matchedCount, status, usableCount }: typeof audienceTargets.$inferSelect,
  { isSent, minimumPeople }: { isSent: boolean; minimumPeople: number | undefined },
) {
  if (usableCount === 0) {
    return {
      status: 'too_small' as const,
      matchedCount: 0,
      isMatchedExact: true,
      waitingSince: null,
    };
  }
  const waitsForFirst = matchedCount === null || (isSent && matchedCount === 0);
  if (waitsForFirst) {
    return { status: 'matching' as const, matchedCount: null, isMatchedExact: null };
  }
  if (status === 'ready' || status === 'too_small') {
    return { status };
  }
  const isTooSmall = matchedCount < (minimumPeople ?? 0);
  return { status: isTooSmall ? ('too_small' as const) : ('ready' as const) };
}

export function finishSync(
  database: Database,
  {
    at,
    isSent,
    minimumPeople,
    ...reference
  }: SyncReference & { at: Date; isSent: boolean; minimumPeople: number | undefined },
): Promise<boolean> {
  const { targetId, syncId } = reference;
  return whileRunning(database, reference, async (transaction, sync) => {
    const [target] = await transaction
      .select()
      .from(audienceTargets)
      .where(eq(audienceTargets.id, targetId));
    if (target === undefined) {
      return;
    }
    const counted = sync.addedCount + sync.removedCount + sync.refusedCount + sync.notRemovedCount;
    const hasSent = isSent || counted > 0 || sync.externalRequestIds.length > 0;
    await changeTarget(transaction, targetId, {
      ...describeResult(target, { isSent: hasSent, minimumPeople }),
      failure: null,
      syncedRevision: sync.revision,
      lastSyncedAt: at,
    });
    if (sync.kind === 'change' && !hasSent) {
      await transaction.delete(audienceSyncs).where(eq(audienceSyncs.id, syncId));
    } else {
      await transaction
        .update(audienceSyncs)
        .set({ status: 'finished', finishedAt: sql`clock_timestamp()` })
        .where(eq(audienceSyncs.id, syncId));
    }
  });
}

export function failSync(
  database: Database,
  {
    failure,
    at,
    words,
    ...reference
  }: SyncReference & { failure: SyncFailure; at: Date; words: string },
): Promise<boolean> {
  const { targetId, syncId } = reference;
  return whileRunning(database, reference, async (transaction, { revision }) => {
    await transaction
      .update(audienceSyncs)
      .set({ status: 'failed', failure, finishedAt: sql`clock_timestamp()` })
      .where(eq(audienceSyncs.id, syncId));
    await changeTarget(transaction, targetId, {
      syncedRevision: revision,
      ...(failure === 'signed_out' ? {} : { status: 'failed', failure }),
    });
    const target = await readTarget(transaction, targetId);
    if (failure !== 'signed_out' && target !== undefined) {
      await recordNotice(transaction, {
        workspaceId: target.workspaceId,
        kind: 'failure',
        key: `sync:${target.audience.id}:${at.toISOString().slice(0, 10)}`,
        subject: `${target.audience.name} stopped updating on ${platformLabels[target.platform]}`,
        text: words,
        path: `/ads/${target.audience.id}`,
      });
    }
  });
}
