import type { ColumnProgress, ListColumn, RunBar, RunRecord } from '@swift-wing/shared';
import { and, count, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  enrichedCells,
  listBuilds,
  runCells,
  sheetRows,
  sheets,
  waterfallVersions,
} from '../schema/index.ts';
import { listLiveColumns, liveRowsOf } from './lead-filters.ts';
import type { LiveColumn, SheetReference } from './lead-filters.ts';
import { countRunLeads, listNewestColumnRuns, listRunBarRuns } from './run-progress.ts';

export async function findListKind(
  database: Pick<Database, 'select'>,
  { sheetId, workspaceId }: SheetReference,
) {
  const [sheet] = await database
    .select({
      id: sheets.id,
      name: sheets.name,
      source: sheets.source,
      isLive: sheets.isLive,
    })
    .from(sheets)
    .where(
      and(eq(sheets.id, sheetId), eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt)),
    );
  return sheet;
}

function listOutputs(database: Database, sheetId: string) {
  return database
    .selectDistinctOn([waterfallVersions.columnId], {
      columnId: waterfallVersions.columnId,
      output: waterfallVersions.output,
    })
    .from(waterfallVersions)
    .where(and(eq(waterfallVersions.sheetId, sheetId), isNotNull(waterfallVersions.columnId)))
    .orderBy(waterfallVersions.columnId, desc(waterfallVersions.number));
}

function countResults(database: Database, sheetId: string, columnIds: string[]) {
  const isActive = sql`exists (select 1 from ${runCells}
    where ${runCells.rowId} = ${enrichedCells.rowId}
      and ${runCells.heldColumnId} = ${enrichedCells.columnId}
      and ${runCells.status} in ('queued', 'running'))`;
  return database
    .select({
      columnId: enrichedCells.columnId,
      total: count(),
      found: sql`count(*) filter (where ${enrichedCells.status} = 'found')`.mapWith(Number),
      failed:
        sql`count(*) filter (where ${enrichedCells.status} = 'error' and ${enrichedCells.editedAt} is null and not ${isActive})`.mapWith(
          Number,
        ),
    })
    .from(enrichedCells)
    .innerJoin(sheetRows, eq(sheetRows.id, enrichedCells.rowId))
    .where(and(inArray(enrichedCells.columnId, columnIds), liveRowsOf(sheetId)))
    .groupBy(enrichedCells.columnId);
}

const progressStates = {
  starting: 'active',
  running: 'active',
  stopping: 'active',
  ending: 'active',
  paused: 'paused',
  stopped: 'paused',
  finished: 'done',
  ended: 'done',
} as const;

function describeProgress(
  run: RunRecord | undefined,
  results: { total: number; found: number } | undefined,
): ColumnProgress {
  const found = results?.found ?? 0;
  if (run === undefined) {
    return { state: (results?.total ?? 0) > 0 ? 'done' : 'not_run', done: 0, total: 0, found };
  }
  return {
    state: progressStates[run.status],
    done: run.doneCount,
    total: run.leadCount,
    found,
  };
}

async function describeColumns(
  database: Database,
  reference: SheetReference,
  columns: readonly LiveColumn[],
): Promise<ListColumn[]> {
  const enrichedIds = columns.flatMap(({ id, kind }) => (kind === 'waterfall' ? [id] : []));
  if (enrichedIds.length === 0) {
    return columns.map((column) => ({ ...column, output: null, failedCount: 0, progress: null }));
  }
  const [outputs, results, newestRuns] = await Promise.all([
    listOutputs(database, reference.sheetId),
    countResults(database, reference.sheetId, enrichedIds),
    listNewestColumnRuns(database, reference),
  ]);
  return columns.map((column) => {
    const isOwn = ({ columnId }: { columnId: string | null }) => columnId === column.id;
    const counts = results.find(isOwn);
    return {
      ...column,
      output: outputs.find(isOwn)?.output ?? null,
      failedCount: counts?.failed ?? 0,
      progress:
        column.kind === 'waterfall' ? describeProgress(newestRuns.find(isOwn), counts) : null,
    };
  });
}

async function describeBar(database: Database, reference: SheetReference): Promise<RunBar> {
  const shown = await listRunBarRuns(database, reference);
  if (shown.length === 0) {
    return null;
  }
  const leads = await countRunLeads(
    database,
    shown.map(({ id }) => id),
  );
  return { runs: shown, ...leads };
}

async function findBuild(database: Database, sheetId: string) {
  const [build] = await database
    .select({
      status: listBuilds.status,
      addedCount: listBuilds.addedCount,
      requestedCount: listBuilds.requestedCount,
    })
    .from(listBuilds)
    .where(eq(listBuilds.sheetId, sheetId))
    .orderBy(desc(listBuilds.createdAt), desc(listBuilds.id))
    .limit(1);
  return build ?? null;
}

export async function findListHead(database: Database, reference: SheetReference) {
  const sheet = await findListKind(database, reference);
  if (sheet === undefined) {
    return undefined;
  }
  const liveColumns = await listLiveColumns(database, sheet.id);
  const [columns, leadCount, runBar, build] = await Promise.all([
    describeColumns(database, reference, liveColumns),
    database.$count(sheetRows, liveRowsOf(sheet.id)),
    describeBar(database, reference),
    findBuild(database, sheet.id),
  ]);
  return { ...sheet, columns, leadCount, runBar, build };
}
