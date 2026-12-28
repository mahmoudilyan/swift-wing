import { and, eq, isNotNull, isNull, notExists, notInArray } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { enrichedCells, listBuilds, runs, sheets, waterfallVersions } from '../schema/index.ts';
import { finishedStatuses } from './run-status.ts';

type SheetRequest = { workspaceId: string; sheetId: string };

type NewSheet = {
  workspaceId: string;
  name: string;
  nextColumnKey?: number;
};

export async function createSheet(database: Pick<Database, 'insert'>, sheet: NewSheet) {
  const [created] = await database.insert(sheets).values(sheet).returning({ id: sheets.id });
  if (created === undefined) {
    throw new Error('The sheet was not created');
  }
  return created.id;
}

export async function findSheet(
  database: Pick<Database, 'select'>,
  { workspaceId, sheetId }: SheetRequest,
) {
  const [sheet] = await database
    .select({ id: sheets.id, name: sheets.name })
    .from(sheets)
    .where(
      and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    );
  return sheet;
}

async function lockSheet(transaction: Transaction, { workspaceId, sheetId }: SheetRequest) {
  await transaction
    .select({ id: sheets.id })
    .from(sheets)
    .where(and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId)))
    .for('update');
}

async function isPurgeable(transaction: Transaction, { workspaceId, sheetId }: SheetRequest) {
  const unfinishedRuns = transaction
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.sheetId, sheets.id), notInArray(runs.status, [...finishedStatuses])));
  const runningBuilds = transaction
    .select({ id: listBuilds.id })
    .from(listBuilds)
    .where(and(eq(listBuilds.sheetId, sheets.id), eq(listBuilds.status, 'running')));
  const [sheet] = await transaction
    .select({ id: sheets.id })
    .from(sheets)
    .where(
      and(
        eq(sheets.id, sheetId),
        eq(sheets.workspaceId, workspaceId),
        isNotNull(sheets.deletedAt),
        notExists(unfinishedRuns),
        notExists(runningBuilds),
      ),
    );
  return sheet !== undefined;
}

export function purgeSheet(database: Database, request: SheetRequest) {
  return database.transaction(async (transaction) => {
    await lockSheet(transaction, request);
    if (!(await isPurgeable(transaction, request))) {
      return false;
    }
    const { sheetId } = request;
    await transaction.delete(enrichedCells).where(eq(enrichedCells.sheetId, sheetId));
    await transaction.delete(runs).where(eq(runs.sheetId, sheetId));
    await transaction.delete(waterfallVersions).where(eq(waterfallVersions.sheetId, sheetId));
    await transaction.delete(sheets).where(eq(sheets.id, sheetId));
    return true;
  });
}
