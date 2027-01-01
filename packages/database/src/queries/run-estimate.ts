import {
  listColumnSteps,
  totalPriceMicros,
  totalWithoutAnswerMicros,
} from '@swift-wing/enrichment';
import type { ColumnStep } from '@swift-wing/enrichment';
import type { ColumnOutput, LeadSelection, RunGroups } from '@swift-wing/shared';
import { and, asc, count, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  enrichedCells,
  runCells,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallVersions,
  workspaces,
} from '../schema/index.ts';
import { lockSheet, saveWaterfallVersion } from './enrichment-columns.ts';
import { listLiveColumns, liveRowsOf, matchSelection } from './lead-filters.ts';
import type { SheetReference } from './lead-filters.ts';
import { startRun } from './start-run.ts';
import type { StartRunResult } from './start-run.ts';

export type RunScope = SheetReference & {
  columnId: string;
  selection: LeadSelection;
  include: RunGroups;
};

type RunGroup = 'held' | 'typed' | 'failed' | 'notFound' | 'found' | 'fresh';

async function selectScope(
  database: Pick<Database, 'select'>,
  { columnId, selection, sheetId }: RunScope,
) {
  const columns = await listLiveColumns(database, sheetId);
  const isEnriched = columns.some(({ id, kind }) => id === columnId && kind === 'waterfall');
  const group = sql`case
    when exists (select 1 from ${runCells}
      where ${runCells.rowId} = ${sheetRows.id} and ${runCells.heldColumnId} = ${columnId}::uuid) then 'held'
    when ${enrichedCells.editedAt} is not null then 'typed'
    when ${enrichedCells.status} = 'error' then 'failed'
    when ${enrichedCells.status} = 'not_found' then 'notFound'
    when ${enrichedCells.status} = 'found' then 'found'
    else 'fresh' end`;
  return database
    .select({
      id: sheetRows.id,
      position: sheetRows.position,
      group: group.mapWith((name: RunGroup) => name).as('run_group'),
    })
    .from(sheetRows)
    .leftJoin(
      enrichedCells,
      and(eq(enrichedCells.rowId, sheetRows.id), eq(enrichedCells.columnId, columnId)),
    )
    .where(
      and(
        liveRowsOf(sheetId),
        isEnriched ? matchSelection(selection, { columns, columnId }) : sql`false`,
      ),
    )
    .as('scope');
}

function listIncluded({ include, selection }: RunScope): RunGroup[] {
  const { failed, found, notFound, typed } = include;
  const isFailedScope = selection.kind === 'failed';
  return [
    'fresh',
    ...(failed || isFailedScope ? (['failed'] as const) : []),
    ...(notFound ? (['notFound'] as const) : []),
    ...(found ? (['found'] as const) : []),
    ...(typed ? (['typed'] as const) : []),
  ];
}

export async function estimateRun(database: Pick<Database, 'select'>, scope: RunScope) {
  const rows = await selectScope(database, scope);
  const totals = await database
    .select({ group: rows.group, total: count() })
    .from(rows)
    .groupBy(rows.group);
  const totalOf = (group: RunGroup) => totals.find((row) => row.group === group)?.total ?? 0;
  return {
    scopeCount: totals.reduce((sum, { total }) => sum + total, 0),
    runCount: listIncluded(scope).reduce((sum, group) => sum + totalOf(group), 0),
    heldCount: totalOf('held'),
    counts: {
      failed: totalOf('failed'),
      notFound: totalOf('notFound'),
      found: totalOf('found'),
      typed: totalOf('typed'),
    },
  };
}

export async function listRunnableRows(database: Pick<Database, 'select'>, scope: RunScope) {
  const rows = await selectScope(database, scope);
  const runnable = await database
    .select({ id: rows.id })
    .from(rows)
    .where(sql`${rows.group} = any(${sql.param(listIncluded(scope))}::text[])`)
    .orderBy(asc(rows.position), asc(rows.id));
  return runnable.map(({ id }) => id);
}

export async function findDefaultLimits(database: Pick<Database, 'select'>, workspaceId: string) {
  const [limits] = await database
    .select({
      runMicros: workspaces.defaultRunLimitMicros,
      leadMicros: workspaces.defaultLeadLimitMicros,
    })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  if (limits === undefined) {
    throw new Error('The workspace does not exist');
  }
  return limits;
}

function listAffordableSteps(output: ColumnOutput, mostMicros: number): readonly ColumnStep[] {
  return listColumnSteps(output).filter(({ priceMicros }) => priceMicros <= mostMicros);
}

export function mostForOneLead(output: ColumnOutput, leadLimitMicros: number | null) {
  const most = leadLimitMicros ?? Infinity;
  return Math.min(totalPriceMicros(listAffordableSteps(output, most)), most);
}

export function mostWithoutAnswer(output: ColumnOutput, leadLimitMicros: number | null) {
  const most = leadLimitMicros ?? Infinity;
  return Math.min(totalWithoutAnswerMicros(listAffordableSteps(output, most)), most);
}

export function countLeftOutSources(output: ColumnOutput, leadLimitMicros: number | null) {
  const all = listColumnSteps(output);
  return all.length - listAffordableSteps(output, leadLimitMicros ?? Infinity).length;
}

export type StartColumnRunResult = StartRunResult | { status: 'live_list' | 'limit_required' };

export async function startColumnRun(
  database: Database | Transaction,
  { limitMicros, ...scope }: RunScope & { limitMicros: number | null },
): Promise<StartColumnRunResult> {
  return database.transaction(async (transaction): Promise<StartColumnRunResult> => {
    const { columnId, sheetId, workspaceId } = scope;
    const sheet = await lockSheet(transaction, scope);
    if (sheet === undefined) {
      return { status: 'not_found' };
    }
    if (sheet.isLive) {
      return { status: 'live_list' };
    }
    const waterfall = await saveWaterfallVersion(transaction, { columnId, sheetId, workspaceId });
    if (waterfall === undefined) {
      return { status: 'not_found' };
    }
    const { leadMicros } = await findDefaultLimits(transaction, workspaceId);
    if (limitMicros === null && mostForOneLead(waterfall.output, leadMicros) > 0) {
      return { status: 'limit_required' };
    }
    const rowIds = await listRunnableRows(transaction, scope);
    if (rowIds.length === 0) {
      return { status: 'no_rows' };
    }
    return startRun(transaction, {
      workspaceId,
      versionId: waterfall.versionId,
      columnName: waterfall.columnName,
      kind: 'full',
      rowIds,
      spendingLimitMicros: limitMicros,
    });
  });
}

export async function findEnrichedOutput(
  database: Database,
  { columnId, sheetId, workspaceId }: SheetReference & { columnId: string },
): Promise<ColumnOutput | undefined> {
  const [found] = await database
    .select({ output: waterfallVersions.output })
    .from(waterfallVersions)
    .innerJoin(sheets, eq(sheets.id, waterfallVersions.sheetId))
    .innerJoin(sheetColumns, eq(sheetColumns.id, waterfallVersions.columnId))
    .where(
      and(
        eq(waterfallVersions.columnId, columnId),
        eq(sheets.id, sheetId),
        eq(sheets.workspaceId, workspaceId),
        isNull(sheets.deletedAt),
        isNull(sheetColumns.deletedAt),
      ),
    )
    .orderBy(desc(waterfallVersions.number))
    .limit(1);
  return found?.output;
}
