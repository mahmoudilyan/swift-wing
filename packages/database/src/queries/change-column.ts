import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { sheetColumns } from '../schema/index.ts';
import { markDeletedColumn } from './agreement-marks.ts';
import { listReaders, lockSheet } from './enrichment-columns.ts';
import { listLiveColumns } from './lead-filters.ts';
import type { SheetReference } from './lead-filters.ts';
import { endSheetRuns } from './run-control.ts';

type ColumnReference = SheetReference & { columnId: string };

export type DeleteColumnResult =
  | { status: 'deleted'; endedRunIds: string[]; deletedDateCount: number }
  | { status: 'in_use'; columnName: string; readerName: string }
  | { status: 'not_found' | 'live_list' };

export function renameColumn(
  database: Database,
  { columnId, name, ...reference }: ColumnReference & { name: string },
): Promise<'renamed' | 'name_taken' | 'not_found' | 'live_list'> {
  return database.transaction(async (transaction) => {
    const sheet = await lockSheet(transaction, reference);
    const columns = await listLiveColumns(transaction, reference.sheetId);
    if (sheet === undefined || !columns.some(({ id }) => id === columnId)) {
      return 'not_found';
    }
    if (sheet.isLive) {
      return 'live_list';
    }
    const wanted = name.trim();
    const isTaken = columns.some(
      (column) =>
        column.id !== columnId && column.name.trim().toLowerCase() === wanted.toLowerCase(),
    );
    if (isTaken) {
      return 'name_taken';
    }
    await transaction
      .update(sheetColumns)
      .set({ name: wanted })
      .where(eq(sheetColumns.id, columnId));
    return 'renamed';
  });
}

export function deleteColumn(
  database: Database,
  { columnId, ...reference }: ColumnReference,
): Promise<DeleteColumnResult> {
  return database.transaction(async (transaction): Promise<DeleteColumnResult> => {
    const sheet = await lockSheet(transaction, reference);
    const columns = await listLiveColumns(transaction, reference.sheetId);
    const column = columns.find(({ id }) => id === columnId);
    if (sheet === undefined || column === undefined) {
      return { status: 'not_found' };
    }
    if (sheet.isLive) {
      return { status: 'live_list' };
    }
    const readers = await listReaders(transaction, reference.sheetId);
    const reader = columns.find(
      ({ id }) => id !== columnId && readers.get(id)?.includes(columnId) === true,
    );
    if (reader !== undefined) {
      return { status: 'in_use', columnName: column.name, readerName: reader.name };
    }
    const endedRunIds = await endSheetRuns(transaction, { ...reference, columnId });
    const deletedDateCount =
      column.field === 'agreed_to_ads_on'
        ? await markDeletedColumn(transaction, reference.sheetId, column)
        : 0;
    await transaction
      .update(sheetColumns)
      .set({ deletedAt: sql`clock_timestamp()` })
      .where(and(eq(sheetColumns.id, columnId), isNull(sheetColumns.deletedAt)));
    return { status: 'deleted', endedRunIds, deletedDateCount };
  });
}
