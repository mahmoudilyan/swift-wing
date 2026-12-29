import type { SignalKind } from '@swift-wing/shared';
import { and, asc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { signalSchedules } from '../schema/index.ts';
import type { JobCheckProgress } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { listCheckableSignals } from './signal-money.ts';
import type { CheckableSignal } from './signal-money.ts';

export type SignalCheckClaim = CheckableSignal & {
  from: Date;
  to: Date;
  dueAt: Date;
  progress: JobCheckProgress | null;
};

const isUnclaimed = { claimId: null, claimedUntil: null };

export function claimSignalChecks(
  database: Database,
  {
    kind,
    at,
    until,
    limit,
    claimId,
  }: { kind: SignalKind; at: Date; until: Date; limit: number; claimId: string },
): Promise<SignalCheckClaim[]> {
  return database.transaction(async (transaction) => {
    const checkable = await listCheckableSignals(transaction, { kind, at });
    if (checkable.length === 0) {
      return [];
    }
    const signalIds = checkable.map(({ signalId }) => signalId);
    await transaction
      .insert(signalSchedules)
      .values(signalIds.map((signalId) => ({ signalId, nextCheckAt: at })))
      .onConflictDoNothing();
    const due = await transaction
      .select()
      .from(signalSchedules)
      .where(
        and(
          isOneOf(signalSchedules.signalId, signalIds),
          lte(signalSchedules.nextCheckAt, at),
          or(isNull(signalSchedules.claimedUntil), lte(signalSchedules.claimedUntil, at)),
        ),
      )
      .orderBy(asc(signalSchedules.nextCheckAt), asc(signalSchedules.signalId))
      .limit(limit)
      .for('no key update', { skipLocked: true });
    const schedules = new Map(due.map((schedule) => [schedule.signalId, schedule]));
    await transaction
      .update(signalSchedules)
      .set({ claimId, claimedUntil: until })
      .where(isOneOf(signalSchedules.signalId, [...schedules.keys()]));
    return checkable.flatMap((signal) => {
      const schedule = schedules.get(signal.signalId);
      if (schedule === undefined) {
        return [];
      }
      const { enabledSince } = signal;
      const { nextCheckAt: dueAt, progress, readUntil } = schedule;
      const isOurs = progress?.since === enabledSince.toISOString();
      const from = readUntil !== null && readUntil > enabledSince ? readUntil : enabledSince;
      return [{ ...signal, from, to: at, dueAt, progress: isOurs ? progress : null }];
    });
  });
}

export async function releaseSignalChecks(
  database: Pick<Database, 'update'>,
  {
    claimId,
    signalIds,
    retryAt,
  }: { claimId: string; signalIds: readonly string[]; retryAt?: Date },
): Promise<void> {
  await database
    .update(signalSchedules)
    .set({ ...isUnclaimed, ...(retryAt === undefined ? {} : { nextCheckAt: retryAt }) })
    .where(and(eq(signalSchedules.claimId, claimId), isOneOf(signalSchedules.signalId, signalIds)));
}

export async function saveSignalCheckProgress(
  database: Pick<Database, 'update'>,
  {
    claimId,
    signalId,
    progress,
    until,
  }: { claimId: string; signalId: string; progress: JobCheckProgress; until: Date },
): Promise<boolean> {
  const { rowCount } = await database
    .update(signalSchedules)
    .set({ progress, claimedUntil: until })
    .where(and(eq(signalSchedules.claimId, claimId), eq(signalSchedules.signalId, signalId)));
  return rowCount === 1;
}

export async function finishSignalCheck(
  database: Pick<Database, 'update'>,
  {
    claimId,
    signalId,
    readUntil,
    nextCheckAt,
    at,
  }: { claimId: string; signalId: string; readUntil: Date; nextCheckAt: Date; at: Date },
): Promise<boolean> {
  const until = sql.param(readUntil, signalSchedules.readUntil);
  const { rowCount } = await database
    .update(signalSchedules)
    .set({
      ...isUnclaimed,
      ...{ nextCheckAt, checkedAt: at, progress: null },
      readUntil: sql`greatest(${signalSchedules.readUntil}, ${until})`,
    })
    .where(and(eq(signalSchedules.claimId, claimId), eq(signalSchedules.signalId, signalId)));
  return rowCount === 1;
}
