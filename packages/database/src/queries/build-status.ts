import { findTechnology } from '@swift-wing/shared';
import type { ListBuild } from '@swift-wing/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { listBuilds, sheets } from '../schema/index.ts';
import { endsEarly } from './company-pages.ts';
import { settleSearchCredits } from './credits.ts';
import { lockList } from './lock-list.ts';
import { lockUsage } from './usage.ts';

export type OpenBuild = {
  id: string;
  workspaceId: string;
  usageMonth: string;
  reservedMicros: number;
};

export async function closeBuild(
  transaction: Transaction,
  { id, workspaceId, usageMonth: month, reservedMicros }: OpenBuild,
  status: 'finished' | 'failed' | 'cancelled',
) {
  await transaction
    .update(listBuilds)
    .set({
      status,
      reservedMicros: 0,
      finishedAt: sql`clock_timestamp()`,
      pending: [],
      waitingFor: null,
      waitingUntil: null,
    })
    .where(eq(listBuilds.id, id));
  await settleSearchCredits(transaction, {
    workspaceId,
    month,
    releasedMicros: reservedMicros,
    spentMicros: 0,
  });
}

export async function cancelSheetBuild(
  transaction: Transaction,
  { workspaceId, sheetId }: { workspaceId: string; sheetId: string },
) {
  const selectRunning = () =>
    transaction
      .select({
        id: listBuilds.id,
        usageMonth: listBuilds.usageMonth,
        reservedMicros: listBuilds.reservedMicros,
      })
      .from(listBuilds)
      .where(and(eq(listBuilds.sheetId, sheetId), eq(listBuilds.status, 'running')));
  const [seen] = await selectRunning();
  if (seen === undefined) {
    return;
  }
  await lockUsage(transaction, { workspaceId, month: seen.usageMonth });
  const [build] = await selectRunning().for('update');
  if (build !== undefined) {
    await closeBuild(transaction, { ...build, workspaceId }, 'cancelled');
  }
}

export async function findListBuild(
  database: Pick<Database, 'select'>,
  { workspaceId, sheetId }: { workspaceId: string; sheetId: string },
): Promise<ListBuild | null> {
  const [found] = await database
    .select({
      status: listBuilds.status,
      kind: listBuilds.kind,
      addedCount: listBuilds.addedCount,
      requestedCount: listBuilds.requestedCount,
      finishedAt: listBuilds.finishedAt,
      checkedCount: listBuilds.checkedCount,
      goneCount: listBuilds.goneCount,
      outsideCount: listBuilds.outsideCount,
      knownCount: listBuilds.knownCount,
      unfitCount: listBuilds.unfitCount,
      unconfirmedCount: listBuilds.unconfirmedCount,
      changedCount: listBuilds.changedCount,
      uncheckedCount: listBuilds.uncheckedCount,
      waitingFor: listBuilds.waitingFor,
      waitingUntil: listBuilds.waitingUntil,
      branch: listBuilds.branch,
      pagesRead: listBuilds.pagesRead,
      query: listBuilds.query,
    })
    .from(listBuilds)
    .innerJoin(sheets, eq(sheets.id, listBuilds.sheetId))
    .where(and(eq(listBuilds.sheetId, sheetId), eq(sheets.workspaceId, workspaceId)))
    .orderBy(desc(listBuilds.createdAt), desc(listBuilds.id))
    .limit(1);
  if (found === undefined) {
    return null;
  }
  const { status, kind, addedCount, requestedCount, finishedAt, waitingFor, ...rest } = found;
  const { branch, pagesRead, query, waitingUntil, ...companies } = rest;
  const { knownCount } = companies;
  const endedEarly =
    status === 'finished' &&
    endsEarly({ addedCount, branch, knownCount, pagesRead, query, requestedCount });
  const waiting =
    waitingUntil === null
      ? null
      : {
          platform: findTechnology(waitingFor ?? '')?.name ?? null,
          until: waitingUntil.toISOString(),
        };
  return {
    status,
    addedCount,
    requestedCount,
    finishedAt: finishedAt?.toISOString() ?? null,
    companies: kind === 'companies' ? { ...companies, endedEarly, waiting } : null,
  };
}

export function cancelListBuild(
  database: Database,
  list: { workspaceId: string; sheetId: string },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    if ((await lockList(transaction, list)) === undefined) {
      return false;
    }
    await cancelSheetBuild(transaction, list);
    return true;
  });
}
