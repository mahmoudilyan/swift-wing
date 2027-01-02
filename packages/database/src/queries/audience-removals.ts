import { and, eq, exists, gt, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  audienceAdditions,
  audienceMembers,
  audiences,
  audienceSyncs,
  audienceTargets,
  doNotContact,
  doNotContactPhones,
  sheetRows,
  sheetStats,
} from '../schema/index.ts';
import { countPlannedMembers, removeUnseenMembers, whilePlanning } from './audience-members.ts';
import { isKeptTarget } from './audience-targets.ts';

type Reader = Pick<Database, 'select'>;
type RemovalPlan = { targetId: string; planId: string };

const hour = 3_600_000;
const checkEveryMs = 23 * hour;
const countAgainMs = hour / 4;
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

export function hasChangedLeads(database: Reader) {
  const isNewer = sql`${sheetStats.changedAt} > ${audienceTargets.listReadAt} - interval '1 minute'`;
  const ownList = database
    .select({ id: audiences.id })
    .from(audiences)
    .innerJoin(sheetStats, eq(sheetStats.sheetId, audiences.sheetId))
    .where(and(eq(audiences.id, audienceTargets.audienceId), isNewer));
  const addedLeads = database
    .select({ rowId: audienceAdditions.rowId })
    .from(audienceAdditions)
    .innerJoin(sheetRows, eq(sheetRows.id, audienceAdditions.rowId))
    .innerJoin(sheetStats, eq(sheetStats.sheetId, sheetRows.sheetId))
    .where(and(eq(audienceAdditions.audienceId, audienceTargets.audienceId), isNewer));
  return sql`(${exists(ownList)} or ${exists(addedLeads)})`;
}

function wasReadBefore(at: Date, ms: number) {
  return lte(audienceTargets.listReadAt, new Date(at.getTime() - ms));
}

export function mayAskAgain(at: Date) {
  return or(
    isNull(audienceTargets.removalPlanId),
    ne(audienceTargets.status, 'failed'),
    wasReadBefore(at, hour),
  );
}

export function areRemovalsDue(
  database: Reader,
  { at, isSignedOut }: { at: Date; isSignedOut: boolean },
) {
  return and(
    hasPeople(database),
    or(
      wasReadBefore(at, checkEveryMs),
      hasNewOptOuts(database),
      isSignedOut
        ? or(
            isNull(audienceTargets.removalPlanId),
            and(wasReadBefore(at, countAgainMs), hasChangedLeads(database)),
          )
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
      .where(and(eq(audienceTargets.id, targetId), isKeptTarget()))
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
  { leadCount, listReadAt, ...plan }: RemovalPlan & { leadCount: number; listReadAt: Date },
): Promise<boolean> {
  return whilePlanning(database, { ...plan, syncId: null }, async (transaction) => {
    await removeUnseenMembers(transaction, plan);
    const { usable } = await countPlannedMembers(transaction, plan);
    await transaction
      .update(audienceTargets)
      .set({ leadCount, usableCount: Math.min(usable, leadCount), listReadAt })
      .where(eq(audienceTargets.id, plan.targetId));
  });
}
