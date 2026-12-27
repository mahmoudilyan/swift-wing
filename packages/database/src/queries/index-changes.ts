import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  max,
  notExists,
  sql,
} from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { leadChanges, leads, sheetRows, sheets } from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { indexRows, lockWorkspaceLeads } from './leads.ts';
import { refreshSheetStats } from './list-stats.ts';
import { syncLiveLists } from './live-lists.ts';

const batchSize = 2000;

type Progress = { onProgress?: (() => void) | undefined };

type Change = { id: number; sheetId: string; rowId: string | null; changedAt: Date };

type ListChanges = {
  sheetId: string;
  isLive: boolean;
  isWhole: boolean;
  changeIds: number[];
  rowIds: Set<string>;
  changedAt: Date;
};

type WorkspaceChanges = { workspaceId: string; lists: ListChanges[] };

function deleteChanges(database: Pick<Database, 'delete'>, changeIds: readonly number[]) {
  return database
    .delete(leadChanges)
    .where(sql`${leadChanges.id} = any(${sql.param([...changeIds])}::bigint[])`);
}

function selectChanges(database: Database) {
  return database
    .select({
      id: leadChanges.id,
      sheetId: leadChanges.sheetId,
      rowId: leadChanges.rowId,
      changedAt: leadChanges.changedAt,
    })
    .from(leadChanges)
    .orderBy(asc(leadChanges.id));
}

function readBatch(
  database: Database,
  { workspaceId, lastId }: { workspaceId?: string; lastId?: number },
): Promise<Change[]> {
  const ownList = database
    .select({ id: sheets.id })
    .from(sheets)
    .where(and(eq(sheets.id, leadChanges.sheetId), eq(sheets.workspaceId, workspaceId ?? '')));
  return selectChanges(database)
    .where(
      and(
        workspaceId === undefined ? undefined : exists(ownList),
        lastId === undefined ? undefined : lte(leadChanges.id, lastId),
      ),
    )
    .limit(batchSize);
}

async function readWholeLists(database: Database, changes: readonly Change[]) {
  const sheetIds = [
    ...new Set(changes.flatMap(({ rowId, sheetId }) => (rowId === null ? [sheetId] : []))),
  ];
  const covered =
    sheetIds.length === 0
      ? []
      : await selectChanges(database).where(inArray(leadChanges.sheetId, sheetIds));
  return { sheetIds, covered };
}

function groupBySheet(changes: readonly Change[]) {
  const sheetChanges = new Map<string, Omit<ListChanges, 'sheetId' | 'isLive' | 'isWhole'>>();
  for (const { id, sheetId, rowId, changedAt } of changes) {
    const known = sheetChanges.get(sheetId) ?? { changeIds: [], rowIds: new Set(), changedAt };
    known.changeIds.push(id);
    if (rowId !== null) {
      known.rowIds.add(rowId);
    }
    known.changedAt = known.changedAt > changedAt ? known.changedAt : changedAt;
    sheetChanges.set(sheetId, known);
  }
  return sheetChanges;
}

function findOwners(database: Database, sheetIds: readonly string[]) {
  return database
    .select({
      sheetId: sheets.id,
      workspaceId: sheets.workspaceId,
      isLive: sheets.isLive,
      isDeleted: isNotNull(sheets.deletedAt).mapWith(Boolean),
    })
    .from(sheets)
    .where(isOneOf(sheets.id, sheetIds));
}

async function groupByWorkspace(
  database: Database,
  batch: readonly Change[],
): Promise<WorkspaceChanges[]> {
  const { sheetIds: wholeSheetIds, covered } = await readWholeLists(database, batch);
  const rowChanges = batch.filter(({ sheetId }) => !wholeSheetIds.includes(sheetId));
  const bySheet = groupBySheet([...rowChanges, ...covered]);
  const workspaces = new Map<string, WorkspaceChanges>();
  for (const { sheetId, workspaceId, isLive, isDeleted } of await findOwners(database, [
    ...bySheet.keys(),
  ])) {
    const workspace = workspaces.get(workspaceId) ?? { workspaceId, lists: [] };
    const changes = bySheet.get(sheetId);
    if (changes !== undefined) {
      const isWhole = isLive || isDeleted || wholeSheetIds.includes(sheetId);
      workspace.lists.push({ sheetId, isLive, isWhole, ...changes });
    }
    workspaces.set(workspaceId, workspace);
    bySheet.delete(sheetId);
  }
  await deleteChanges(
    database,
    [...bySheet.values()].flatMap(({ changeIds }) => changeIds),
  );
  return [...workspaces.values()];
}

function indexInWorkspace(
  database: Database,
  { workspaceId, rowIds }: { workspaceId: string; rowIds: readonly string[] },
) {
  return database.transaction(async (transaction) => {
    await lockWorkspaceLeads(transaction, workspaceId);
    await indexRows(transaction, { workspaceId, rowIds });
  });
}

function removeOldRecords(database: Database, sheetId: string) {
  const liveRow = database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .innerJoin(sheets, eq(sheets.id, sheetRows.sheetId))
    .where(
      and(
        eq(sheetRows.id, leads.rowId),
        isNull(sheetRows.deletedAt),
        isNull(sheets.deletedAt),
        eq(sheets.isLive, false),
      ),
    );
  return database.delete(leads).where(and(eq(leads.sheetId, sheetId), notExists(liveRow)));
}

function listNextRows(database: Database, sheetId: string, afterId: string | undefined) {
  return database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .innerJoin(sheets, eq(sheets.id, sheetRows.sheetId))
    .where(
      and(
        eq(sheetRows.sheetId, sheetId),
        isNull(sheetRows.deletedAt),
        isNull(sheets.deletedAt),
        eq(sheets.isLive, false),
        afterId === undefined ? undefined : gt(sheetRows.id, afterId),
      ),
    )
    .orderBy(asc(sheetRows.id))
    .limit(batchSize);
}

async function indexWholeList(
  database: Database,
  { workspaceId, sheetId, onProgress }: { workspaceId: string; sheetId: string } & Progress,
) {
  await removeOldRecords(database, sheetId);
  let rows = await listNextRows(database, sheetId, undefined);
  while (rows.length > 0) {
    await indexInWorkspace(database, { workspaceId, rowIds: rows.map(({ id }) => id) });
    onProgress?.();
    rows = await listNextRows(database, sheetId, rows.at(-1)?.id);
  }
}

async function hasSourceChanges(transaction: Transaction, workspaceId: string) {
  const [found] = await transaction
    .select({ id: leadChanges.id })
    .from(leadChanges)
    .innerJoin(sheets, eq(sheets.id, leadChanges.sheetId))
    .where(and(eq(sheets.workspaceId, workspaceId), eq(sheets.isLive, false)))
    .limit(1);
  return found !== undefined;
}

function finishWorkspace(
  database: Database,
  { workspaceId, lists }: WorkspaceChanges,
  isBatchFull: boolean,
) {
  return database.transaction(async (transaction) => {
    await lockWorkspaceLeads(transaction, workspaceId);
    await deleteChanges(
      transaction,
      lists.flatMap(({ changeIds }) => changeIds),
    );
    for (const { sheetId, changedAt } of lists) {
      await refreshSheetStats(transaction, { sheetId, changedAt });
    }
    const isIndexChanged = lists.some(({ isLive }) => !isLive);
    if (isIndexChanged && !(isBatchFull && (await hasSourceChanges(transaction, workspaceId)))) {
      await syncLiveLists(transaction, workspaceId);
    }
  });
}

async function indexBatch(
  database: Database,
  { onProgress, ...request }: { workspaceId?: string; lastId?: number } & Progress,
) {
  const batch = await readBatch(database, request);
  for (const workspace of await groupByWorkspace(database, batch)) {
    const { workspaceId, lists } = workspace;
    for (const { sheetId } of lists.filter(({ isWhole }) => isWhole)) {
      await indexWholeList(database, {
        workspaceId,
        sheetId,
        onProgress,
      });
    }
    const rowIds = lists.flatMap((list) => (list.isWhole ? [] : [...list.rowIds]));
    if (rowIds.length > 0) {
      await indexInWorkspace(database, { workspaceId, rowIds });
    }
    await finishWorkspace(database, workspace, batch.length === batchSize);
    onProgress?.();
  }
  return batch.length;
}

export async function hasLeadChanges(database: Database) {
  const [found] = await database.select({ id: leadChanges.id }).from(leadChanges).limit(1);
  return found !== undefined;
}

export async function indexLeadChanges(database: Database, progress: Progress = {}) {
  await indexBatch(database, progress);
  return { hasMore: await hasLeadChanges(database) };
}

export async function indexWorkspaceChanges(
  database: Database,
  { workspaceId, ...progress }: { workspaceId: string } & Progress,
) {
  const [newest] = await database.select({ id: max(leadChanges.id) }).from(leadChanges);
  const lastId = newest?.id;
  if (lastId === null || lastId === undefined) {
    return;
  }
  while ((await indexBatch(database, { workspaceId, lastId, ...progress })) > 0) {
    progress.onProgress?.();
  }
}
