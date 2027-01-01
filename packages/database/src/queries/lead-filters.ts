import { readFilterNumber } from '@swift-wing/shared';
import type {
  LeadFilter,
  LeadFilterOperator,
  LeadFilterStatus,
  LeadSelection,
  LeadView,
} from '@swift-wing/shared';
import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { enrichedCells, runCells, sheetColumns, sheetRows } from '../schema/index.ts';

export type SheetReference = { workspaceId: string; sheetId: string };
export type LiveColumn = Awaited<ReturnType<typeof listLiveColumns>>[number];

export function listLiveColumns(database: Pick<Database, 'select'>, sheetId: string) {
  return database
    .select({
      id: sheetColumns.id,
      key: sheetColumns.key,
      name: sheetColumns.name,
      kind: sheetColumns.kind,
      field: sheetColumns.field,
      width: sheetColumns.width,
    })
    .from(sheetColumns)
    .where(and(eq(sheetColumns.sheetId, sheetId), isNull(sheetColumns.deletedAt)))
    .orderBy(asc(sheetColumns.position), asc(sheetColumns.key));
}

export function liveRowsOf(sheetId: string) {
  return and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt));
}

export function valueOf(key: number) {
  return sql`nullif(btrim(${sheetRows.values} ->> ${String(key)}), '')`;
}

export function numberOf(key: number) {
  return sql`substring(replace(${valueOf(key)}, ',', '') from '^([0-9]{1,15}(?:[.][0-9]{1,6})?)')::numeric`;
}

export const currentStatus = sql`case when ${enrichedCells.editedAt} is null
  or ${enrichedCells.editedAt} is not distinct from (
    select ${runCells.editedAt} from ${runCells}
    where ${runCells.runId} = ${enrichedCells.runId} and ${runCells.rowId} = ${enrichedCells.rowId}
  ) then ${enrichedCells.status}::text end`;

function matchText(key: number, text: string) {
  const pattern = `%${text.replaceAll(/[\\%_]/g, String.raw`\$&`)}%`;
  return sql`${sheetRows.values} ->> ${String(key)} ilike ${pattern}`;
}

type ValueOperator = Extract<LeadFilterOperator, 'contains' | 'equals' | 'less_than' | 'more_than'>;

function matchValue(key: number, operator: ValueOperator, value: string) {
  switch (operator) {
    case 'contains':
      return matchText(key, value);
    case 'equals':
      return sql`lower(${valueOf(key)}) = lower(btrim(${value}))`;
    case 'more_than':
      return sql`${numberOf(key)} > ${readFilterNumber(value) ?? null}::numeric`;
    case 'less_than':
      return sql`${numberOf(key)} < ${readFilterNumber(value) ?? null}::numeric`;
  }
}

function cellMatches(columnId: string, condition: SQL) {
  return sql`exists (select 1 from ${enrichedCells}
    where ${enrichedCells.rowId} = ${sheetRows.id} and ${enrichedCells.columnId} = ${columnId}
      and ${condition})`;
}

const statusConditions: Record<LeadFilterStatus, (column: LiveColumn) => SQL | undefined> = {
  found: ({ id, key }) =>
    and(isNotNull(valueOf(key)), sql`not ${cellMatches(id, isNotNull(enrichedCells.editedAt))}`),
  typed: ({ id, key }) =>
    and(isNotNull(valueOf(key)), cellMatches(id, isNotNull(enrichedCells.editedAt))),
  no_match: ({ id, key }) =>
    and(isNull(valueOf(key)), cellMatches(id, sql`${currentStatus} = 'not_found'`)),
  failed: ({ id, key }) =>
    and(isNull(valueOf(key)), cellMatches(id, sql`${currentStatus} = 'error'`)),
  not_run: ({ id, key }) =>
    and(
      isNull(valueOf(key)),
      sql`not ${cellMatches(id, sql`${currentStatus} in ('found', 'not_found', 'error')`)}`,
    ),
};

function isFilterStatus(value: string): value is LeadFilterStatus {
  return Object.hasOwn(statusConditions, value);
}

function matchFilter({ key, operator, value }: LeadFilter, columns: readonly LiveColumn[]) {
  const column = columns.find((candidate) => candidate.key === key);
  if (column === undefined) {
    return sql`false`;
  }
  switch (operator) {
    case 'is_empty':
      return isNull(valueOf(key));
    case 'is_not_empty':
      return isNotNull(valueOf(key));
    case 'status_is':
      return isFilterStatus(value) ? statusConditions[value](column) : sql`false`;
    default:
      return value === '' ? undefined : matchValue(key, operator, value);
  }
}

export function matchView(
  { filters, search }: Pick<LeadView, 'filters' | 'search'>,
  columns: readonly LiveColumn[],
) {
  const found =
    search === ''
      ? undefined
      : (or(...columns.map(({ key }) => matchText(key, search))) ?? sql`false`);
  return and(found, ...filters.map((filter) => matchFilter(filter, columns)));
}

export function matchSelection(
  selection: LeadSelection,
  { columns, columnId }: { columns: readonly LiveColumn[]; columnId?: string },
) {
  switch (selection.kind) {
    case 'all':
      return undefined;
    case 'failed':
      return columnId === undefined
        ? sql`false`
        : cellMatches(
            columnId,
            sql`${enrichedCells.status} = 'error' and ${enrichedCells.editedAt} is null`,
          );
    case 'rows':
      return sql`${sheetRows.id} = any(${sql.param(selection.rowIds)}::uuid[])`;
    case 'view':
      return and(
        matchView(selection.view, columns),
        sql`${sheetRows.id} <> all(${sql.param(selection.exceptRowIds)}::uuid[])`,
      );
  }
}
