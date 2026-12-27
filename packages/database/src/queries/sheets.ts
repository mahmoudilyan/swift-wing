import { and, asc, count, desc, eq, isNotNull, isNull, notExists, notInArray } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  enrichedCells,
  listBuilds,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallVersions,
} from '../schema/index.ts';
import { finishedStatuses } from './run-status.ts';

export type SheetPageRequest = {
  workspaceId: string;
  sheetId: string;
  page: number;
  pageSize: number;
};

type SheetRequest = Pick<SheetPageRequest, 'workspaceId' | 'sheetId'>;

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

export function listSheets(database: Database, workspaceId: string) {
  return database
    .select({
      id: sheets.id,
      name: sheets.name,
      rowCount: count(sheetRows.id),
    })
    .from(sheets)
    .leftJoin(sheetRows, and(eq(sheetRows.sheetId, sheets.id), isNull(sheetRows.deletedAt)))
    .where(and(eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)))
    .groupBy(sheets.id)
    .orderBy(desc(sheets.createdAt), desc(sheets.id));
}

export async function findSheetPage(database: Database, request: SheetPageRequest) {
  const sheet = await findSheet(database, request);
  if (sheet === undefined) {
    return undefined;
  }
  const liveRows = and(eq(sheetRows.sheetId, sheet.id), isNull(sheetRows.deletedAt));
  const [columns, rows, rowCount] = await Promise.all([
    database
      .select({ id: sheetColumns.id, key: sheetColumns.key, name: sheetColumns.name })
      .from(sheetColumns)
      .where(and(eq(sheetColumns.sheetId, sheet.id), isNull(sheetColumns.deletedAt)))
      .orderBy(asc(sheetColumns.position)),
    database
      .select({ id: sheetRows.id, values: sheetRows.values })
      .from(sheetRows)
      .where(liveRows)
      .orderBy(asc(sheetRows.position), asc(sheetRows.id))
      .limit(request.pageSize)
      .offset((request.page - 1) * request.pageSize),
    database.$count(sheetRows, liveRows),
  ]);
  return { ...sheet, columns, rows, rowCount };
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
