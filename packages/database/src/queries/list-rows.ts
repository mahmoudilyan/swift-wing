import { holdsNumbers } from '@swift-wing/shared';
import type { Lead, LeadSelection, LeadView } from '@swift-wing/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { sheetRows } from '../schema/index.ts';
import { recordEvents } from './events.ts';
import { describeLeads } from './lead-cells.ts';
import type { NumberedRow } from './lead-cells.ts';
import {
  listLiveColumns,
  liveRowsOf,
  matchSelection,
  matchView,
  numberOf,
  valueOf,
} from './lead-filters.ts';
import type { LiveColumn, SheetReference } from './lead-filters.ts';
import { findSheet } from './sheets.ts';

type Page = { offset: number; limit: number };

const streamBatchSize = 5000;
const listOrder = [asc(sheetRows.position), asc(sheetRows.id)];

function numberRows(database: Pick<Database, 'select'>, sheetId: string) {
  return database
    .select({
      id: sheetRows.id,
      number: sql`row_number() over (order by ${sheetRows.position}, ${sheetRows.id})`
        .mapWith(Number)
        .as('number'),
    })
    .from(sheetRows)
    .where(liveRowsOf(sheetId))
    .as('numbered');
}

async function listPlainRows(database: Database, sheetId: string, { limit, offset }: Page) {
  const rows = await database
    .select({ id: sheetRows.id, values: sheetRows.values })
    .from(sheetRows)
    .where(liveRowsOf(sheetId))
    .orderBy(...listOrder)
    .limit(limit)
    .offset(offset);
  return rows.map((row, index) => ({ ...row, number: offset + index + 1 }));
}

function orderBy(sort: LeadView['sort'], columns: readonly LiveColumn[]) {
  const column = columns.find(({ key }) => key === sort?.key);
  if (sort === null || column === undefined) {
    return listOrder;
  }
  const value = holdsNumbers(column.field)
    ? numberOf(sort.key)
    : sql`${valueOf(sort.key)} collate "unicode"`;
  const direction = sort.direction === 'asc' ? asc(value) : desc(value);
  return [sql`${direction} nulls last`, ...listOrder];
}

export async function listLeads(
  database: Database,
  { limit, offset, view, ...reference }: SheetReference & Page & { view: LeadView },
): Promise<{ leads: Lead[]; matchCount: number } | undefined> {
  const sheet = await findSheet(database, reference);
  if (sheet === undefined) {
    return undefined;
  }
  const columns = await listLiveColumns(database, sheet.id);
  const { filters, search, sort } = view;
  const isPlain = search === '' && filters.length === 0 && sort === null;
  const matching = and(liveRowsOf(sheet.id), matchView(view, columns));
  const numbered = numberRows(database, sheet.id);
  const [rows, matchCount] = await Promise.all([
    isPlain
      ? listPlainRows(database, sheet.id, { limit, offset })
      : database
          .select({ id: sheetRows.id, number: numbered.number, values: sheetRows.values })
          .from(sheetRows)
          .innerJoin(numbered, eq(numbered.id, sheetRows.id))
          .where(matching)
          .orderBy(...orderBy(sort, columns))
          .limit(limit)
          .offset(offset),
    database.$count(sheetRows, matching),
  ]);
  return { leads: await describeLeads(database, { ...reference, columns, rows }), matchCount };
}

export async function listLeadsById(
  database: Database,
  { rowIds, sheetId, workspaceId }: SheetReference & { rowIds: readonly string[] },
): Promise<Lead[]> {
  const sheet = await findSheet(database, { workspaceId, sheetId });
  if (sheet === undefined || rowIds.length === 0) {
    return [];
  }
  const numbered = numberRows(database, sheet.id);
  const [columns, rows] = await Promise.all([
    listLiveColumns(database, sheet.id),
    database
      .select({ id: sheetRows.id, number: numbered.number, values: sheetRows.values })
      .from(sheetRows)
      .innerJoin(numbered, eq(numbered.id, sheetRows.id))
      .where(and(liveRowsOf(sheet.id), inArray(sheetRows.id, [...rowIds])))
      .orderBy(...listOrder),
  ]);
  return describeLeads(database, { workspaceId, sheetId, columns, rows });
}

export function deleteLeads(
  database: Database,
  { selection, sheetId, workspaceId }: SheetReference & { selection: LeadSelection },
): Promise<number> {
  return database.transaction(async (transaction) => {
    if ((await findSheet(transaction, { workspaceId, sheetId })) === undefined) {
      return 0;
    }
    const columns = await listLiveColumns(transaction, sheetId);
    const selected = await transaction
      .select({ id: sheetRows.id })
      .from(sheetRows)
      .where(and(liveRowsOf(sheetId), matchSelection(selection, { columns })))
      .orderBy(asc(sheetRows.id))
      .for('update');
    const rowIds = selected.map(({ id }) => id);
    if (rowIds.length > 0) {
      await transaction
        .update(sheetRows)
        .set({ deletedAt: sql`clock_timestamp()` })
        .where(sql`${sheetRows.id} = any(${sql.param(rowIds)}::uuid[])`);
      await recordEvents(transaction, [{ kind: 'lead_left_list', workspaceId, sheetId, rowIds }]);
    }
    return rowIds.length;
  });
}

export async function listSelectedLeads(
  database: Database,
  {
    limit,
    selection,
    sheetId,
    workspaceId,
  }: SheetReference & { selection: LeadSelection; limit: number },
): Promise<string[]> {
  if (selection.kind === 'rows') {
    return [...new Set(selection.rowIds)].slice(0, limit);
  }
  if ((await findSheet(database, { workspaceId, sheetId })) === undefined) {
    return [];
  }
  const columns = await listLiveColumns(database, sheetId);
  const rows = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(and(liveRowsOf(sheetId), matchSelection(selection, { columns })))
    .orderBy(...listOrder)
    .limit(limit);
  return rows.map(({ id }) => id);
}

export async function* streamLeads(
  database: Database,
  { selection, sheetId, workspaceId }: SheetReference & { selection: LeadSelection },
): AsyncGenerator<Pick<NumberedRow, 'id' | 'values'>[]> {
  if ((await findSheet(database, { workspaceId, sheetId })) === undefined) {
    return;
  }
  const columns = await listLiveColumns(database, sheetId);
  const matching = and(liveRowsOf(sheetId), matchSelection(selection, { columns }));
  let last: { position: number; id: string } | undefined;
  for (;;) {
    const after =
      last === undefined
        ? undefined
        : sql`(${sheetRows.position}, ${sheetRows.id}) > (${last.position}::bigint, ${last.id}::uuid)`;
    const rows = await database
      .select({ id: sheetRows.id, position: sheetRows.position, values: sheetRows.values })
      .from(sheetRows)
      .where(and(matching, after))
      .orderBy(...listOrder)
      .limit(streamBatchSize);
    if (rows.length > 0) {
      yield rows.map(({ id, values }) => ({ id, values }));
    }
    if (rows.length < streamBatchSize) {
      return;
    }
    last = rows.at(-1);
  }
}
