import { and, asc, eq, inArray, isNotNull, isNull, lt, notInArray, or } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  audiences,
  billingAccounts,
  enrichedCells,
  leadChanges,
  runs,
  sheetRows,
  sheets,
  stripeEvents,
  waterfallVersions,
  workflows,
  workspaces,
} from '../schema/index.ts';
import { changeRunStatus, finishedStatuses, lockRun } from './run-status.ts';

type DeletionRequest = { workspaceId: string; at: Date };

export async function countWorkspaceContents(
  database: Pick<Database, '$count'>,
  workspaceId: string,
) {
  const [listCount, workflowCount, audienceCount] = await Promise.all([
    database.$count(sheets, and(eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt))),
    database.$count(
      workflows,
      and(eq(workflows.workspaceId, workspaceId), isNull(workflows.deletedAt)),
    ),
    database.$count(
      audiences,
      and(eq(audiences.workspaceId, workspaceId), isNull(audiences.deletedAt)),
    ),
  ]);
  return { listCount, workflowCount, audienceCount };
}

export async function findDeletion(database: Pick<Database, 'select'>, workspaceId: string) {
  const [found] = await database
    .select({
      name: workspaces.name,
      deletedAt: workspaces.deletedAt,
      purgeStartedAt: workspaces.purgeStartedAt,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  const deletedAt = found?.deletedAt ?? null;
  return found === undefined || deletedAt === null ? undefined : { ...found, deletedAt };
}

async function endRun(
  transaction: Transaction,
  { workspaceId, runId }: { workspaceId: string; runId: string },
) {
  await lockRun(transaction, runId);
  const [run] = await transaction
    .select({ status: runs.status, revision: runs.revision })
    .from(runs)
    .where(eq(runs.id, runId));
  return (
    run !== undefined &&
    (await changeRunStatus(transaction, {
      workspaceId,
      runId,
      revision: run.revision,
      from: run.status,
      to: 'ending',
    }))
  );
}

export function deleteWorkspace(
  database: Database,
  { workspaceId, at }: DeletionRequest,
): Promise<{ endingRunIds: string[] }> {
  return database.transaction(async (transaction) => {
    await transaction
      .update(workspaces)
      .set({ deletedAt: at })
      .where(and(eq(workspaces.id, workspaceId), isNull(workspaces.deletedAt)));
    const unfinished = await transaction
      .select({ id: runs.id })
      .from(runs)
      .innerJoin(sheets, eq(sheets.id, runs.sheetId))
      .where(
        and(
          eq(sheets.workspaceId, workspaceId),
          notInArray(runs.status, [...finishedStatuses, 'ending']),
        ),
      )
      .orderBy(asc(runs.id));
    const endingRunIds: string[] = [];
    for (const { id: runId } of unfinished) {
      if (await endRun(transaction, { workspaceId, runId })) {
        endingRunIds.push(runId);
      }
    }
    await transaction
      .update(workflows)
      .set({ enabledSince: null, nextStartAt: null })
      .where(and(eq(workflows.workspaceId, workspaceId), isNotNull(workflows.enabledSince)));
    return { endingRunIds };
  });
}

export type RestoreResult = 'restored' | 'not_deleted' | 'gone';

export function restoreWorkspace(database: Database, workspaceId: string): Promise<RestoreResult> {
  return database.transaction(async (transaction) => {
    const [workspace] = await transaction
      .select({ deletedAt: workspaces.deletedAt, purgeStartedAt: workspaces.purgeStartedAt })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for('no key update');
    if (workspace?.purgeStartedAt !== null) {
      return 'gone';
    }
    if (workspace.deletedAt === null) {
      return 'not_deleted';
    }
    await transaction
      .update(workspaces)
      .set({ deletedAt: null })
      .where(eq(workspaces.id, workspaceId));
    return 'restored';
  });
}

export function listPurgeableWorkspaces(
  database: Pick<Database, 'select'>,
  { deletedBefore }: { deletedBefore: Date },
) {
  return database
    .select({
      workspaceId: workspaces.id,
      clerkOrganizationId: workspaces.clerkOrganizationId,
      stripeCustomerId: billingAccounts.stripeCustomerId,
    })
    .from(workspaces)
    .leftJoin(billingAccounts, eq(billingAccounts.workspaceId, workspaces.id))
    .where(or(isNotNull(workspaces.purgeStartedAt), lt(workspaces.deletedAt, deletedBefore)))
    .orderBy(asc(workspaces.deletedAt), asc(workspaces.id));
}

export type PurgeableWorkspace = Awaited<ReturnType<typeof listPurgeableWorkspaces>>[number];

export async function startWorkspacePurge(
  database: Pick<Database, 'update'>,
  { workspaceId, deletedBefore, at }: DeletionRequest & { deletedBefore: Date },
): Promise<boolean> {
  const { rowCount } = await database
    .update(workspaces)
    .set({ purgeStartedAt: at })
    .where(
      and(
        eq(workspaces.id, workspaceId),
        or(isNotNull(workspaces.purgeStartedAt), lt(workspaces.deletedAt, deletedBefore)),
      ),
    );
  return rowCount === 1;
}

export async function purgeWorkspaceSheets(database: Database, workspaceId: string): Promise<void> {
  const owned = await database
    .select({ id: sheets.id })
    .from(sheets)
    .where(eq(sheets.workspaceId, workspaceId));
  for (const { id: sheetId } of owned) {
    await database.transaction(async (transaction) => {
      const rows = transaction
        .select({ id: sheetRows.id })
        .from(sheetRows)
        .where(eq(sheetRows.sheetId, sheetId));
      await transaction.delete(enrichedCells).where(inArray(enrichedCells.rowId, rows));
      await transaction.delete(runs).where(eq(runs.sheetId, sheetId));
      await transaction.delete(waterfallVersions).where(eq(waterfallVersions.sheetId, sheetId));
      await transaction.delete(sheets).where(eq(sheets.id, sheetId));
      await transaction.delete(leadChanges).where(eq(leadChanges.sheetId, sheetId));
    });
  }
}

export async function purgeWorkspaceRecord(
  database: Database,
  { workspaceId, stripeCustomerId }: Pick<PurgeableWorkspace, 'stripeCustomerId' | 'workspaceId'>,
): Promise<void> {
  await database.transaction(async (transaction) => {
    if (stripeCustomerId !== null) {
      await transaction.delete(stripeEvents).where(eq(stripeEvents.customerId, stripeCustomerId));
    }
    await transaction
      .delete(workspaces)
      .where(and(eq(workspaces.id, workspaceId), isNotNull(workspaces.purgeStartedAt)));
  });
}
