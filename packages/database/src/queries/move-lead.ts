import { leadKeys, maximumListLeads, readLeadField } from '@swift-wing/shared';
import type { ColumnField, LeadField } from '@swift-wing/shared';
import { and, eq, isNull, max, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Transaction } from '../create-database.ts';
import { enrichedCells, liveListLeads, sheetRows } from '../schema/index.ts';
import { countRows } from './append-rows.ts';
import { recordEvents } from './events.ts';
import type { EventCause } from './events.ts';
import { readDeletedDays } from './import-agreements.ts';
import { ensureFieldColumns, listColumns, readFieldKeys } from './list-columns.ts';
import type { ListColumn } from './list-columns.ts';
import { lockList } from './lock-list.ts';
import { readLeadValues } from './read-lead-values.ts';

export type LeadMove = {
  workspaceId: string;
  sheetId: string;
  rowId: string;
  targetSheetId: string;
  cause?: EventCause;
};
export type AddLeadResult = 'added' | 'already_there' | 'list_deleted' | 'live_list' | 'list_full';
export type RemoveLeadResult = 'taken_out' | 'already_gone' | 'list_deleted' | 'live_list';

async function readSource(transaction: Transaction, { sheetId, rowId }: LeadMove) {
  const savedFrom = alias(sheetRows, 'saved_from');
  const [row] = await transaction
    .select({
      leadId: sheetRows.leadId,
      values: sheetRows.values,
      origins: sheetRows.origins,
      phoneTypedAt: sql`coalesce(${savedFrom.phoneTypedAt}, ${sheetRows.phoneTypedAt})`.mapWith(
        sheetRows.phoneTypedAt,
      ),
    })
    .from(sheetRows)
    .leftJoin(liveListLeads, eq(liveListLeads.rowId, sheetRows.id))
    .leftJoin(savedFrom, eq(savedFrom.id, liveListLeads.sourceRowId))
    .where(and(eq(sheetRows.sheetId, sheetId), eq(sheetRows.id, rowId)));
  return row;
}

async function findCopy(transaction: Transaction, targetSheetId: string, leadId: string) {
  const [copy] = await transaction
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(
      and(
        eq(sheetRows.sheetId, targetSheetId),
        eq(sheetRows.leadId, leadId),
        isNull(sheetRows.deletedAt),
      ),
    );
  return copy;
}

type SourceCells = Record<'origins' | 'values', Readonly<Record<string, string>>>;

function readFilled(columns: readonly ListColumn[], { origins, values }: SourceCells) {
  return columns.flatMap(({ field, key, name }) => {
    const value = values[key]?.trim() ?? '';
    return value === ''
      ? []
      : [{ field, name: name.trim().toLowerCase(), value, origin: origins[key] ?? null }];
  });
}

function isAgreement(field: ColumnField | null) {
  return field === 'agreed_to_ads_on' || field === 'ads_agreement';
}

type FilledCell = {
  field: ColumnField | null;
  name: string;
  value: string;
  origin: string | null;
};

function findSource(filled: readonly FilledCell[], column: ListColumn) {
  const sameField = filled.find(({ field }) => field !== null && field === column.field);
  if (sameField !== undefined || readLeadField(column.field) !== null) {
    return sameField;
  }
  return filled.find(
    ({ field, name }) => readLeadField(field) === null && name === column.name.trim().toLowerCase(),
  );
}

async function mapValues(
  transaction: Transaction,
  { sheetId, targetSheetId }: LeadMove,
  cells: SourceCells,
) {
  const filled = readFilled(await listColumns(transaction, sheetId), cells);
  const fields = filled.flatMap(({ field }): LeadField[] => {
    const leadField = readLeadField(field);
    return leadField === null ? [] : [leadField];
  });
  const columns = await ensureFieldColumns(transaction, targetSheetId, fields);
  const mapped = columns.flatMap((column) => {
    const source = findSource(filled, column);
    return source === undefined ? [] : [{ column, value: source.value, origin: source.origin }];
  });
  return mapped;
}

async function keepDeleted(
  transaction: Transaction,
  targetSheetId: string,
  mapped: Awaited<ReturnType<typeof mapValues>>,
) {
  const columns = await listColumns(transaction, targetSheetId);
  const values = Object.fromEntries(mapped.map(({ column, value }) => [column.key, value]));
  const lead = readLeadValues(values, readFieldKeys(columns));
  const findDeletedDay = await readDeletedDays(transaction, targetSheetId, columns);
  const deletedOn = findDeletedDay(leadKeys(lead));
  const hasDate = mapped.some(({ column }) => column.field === 'agreed_to_ads_on');
  const isOver = hasDate && deletedOn !== null && deletedOn >= (lead.agreed_to_ads_on ?? '');
  return {
    deletedOn,
    mapped: isOver ? mapped.filter(({ column: { field } }) => !isAgreement(field)) : mapped,
  };
}

async function insertCopy(
  transaction: Transaction,
  targetSheetId: string,
  {
    deletedOn,
    leadId,
    phoneTypedAt,
    mapped,
  }: {
    deletedOn: string | null;
    leadId: string;
    phoneTypedAt: Date | null;
    mapped: Awaited<ReturnType<typeof mapValues>>;
  },
) {
  const [last] = await transaction
    .select({ position: max(sheetRows.position) })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, targetSheetId));
  const [added] = await transaction
    .insert(sheetRows)
    .values({
      sheetId: targetSheetId,
      leadId,
      phoneTypedAt,
      deletedAgreementOn: deletedOn,
      position: (last?.position ?? 0) + 1,
      values: Object.fromEntries(mapped.map(({ column, value }) => [String(column.key), value])),
      origins: Object.fromEntries(
        mapped.flatMap(({ column, origin }) =>
          origin === null ? [] : [[String(column.key), origin]],
        ),
      ),
    })
    .returning({ id: sheetRows.id });
  if (added === undefined) {
    throw new Error('The lead was not added');
  }
  const typed = mapped.filter(({ column }) => column.kind === 'waterfall');
  if (typed.length > 0) {
    await transaction.insert(enrichedCells).values(
      typed.map(({ column }) => ({
        sheetId: targetSheetId,
        rowId: added.id,
        columnId: column.id,
        editedAt: sql`clock_timestamp()`,
      })),
    );
  }
  return added.id;
}

export async function isLeadInList(
  transaction: Transaction,
  { targetSheetId, ...source }: LeadMove,
): Promise<boolean> {
  const lead = await readSource(transaction, { ...source, targetSheetId });
  return (
    lead !== undefined && (await findCopy(transaction, targetSheetId, lead.leadId)) !== undefined
  );
}

export async function addLeadToList(
  transaction: Transaction,
  move: LeadMove,
): Promise<AddLeadResult> {
  const { targetSheetId, workspaceId, cause } = move;
  const target = await lockList(transaction, { workspaceId, sheetId: targetSheetId });
  if (target === undefined) {
    return 'list_deleted';
  }
  if (target.isLive) {
    return 'live_list';
  }
  const source = await readSource(transaction, move);
  if (source === undefined || (await findCopy(transaction, targetSheetId, source.leadId))) {
    return 'already_there';
  }
  if ((await countRows(transaction, targetSheetId)) >= maximumListLeads) {
    return 'list_full';
  }
  const filled = await mapValues(transaction, move, source);
  const kept = await keepDeleted(transaction, targetSheetId, filled);
  const { leadId, phoneTypedAt } = source;
  const rowId = await insertCopy(transaction, targetSheetId, { leadId, phoneTypedAt, ...kept });
  await recordEvents(transaction, [
    {
      kind: 'lead_joined_list',
      workspaceId,
      sheetId: targetSheetId,
      rowIds: [rowId],
      ...(cause === undefined ? {} : { cause }),
    },
  ]);
  return 'added';
}

export async function removeLeadFromList(
  transaction: Transaction,
  move: LeadMove,
): Promise<RemoveLeadResult> {
  const { targetSheetId, workspaceId, cause } = move;
  const target = await lockList(transaction, { workspaceId, sheetId: targetSheetId });
  if (target === undefined) {
    return 'list_deleted';
  }
  if (target.isLive) {
    return 'live_list';
  }
  const source = await readSource(transaction, move);
  const copy = source && (await findCopy(transaction, targetSheetId, source.leadId));
  if (copy === undefined) {
    return 'already_gone';
  }
  await transaction
    .update(sheetRows)
    .set({ deletedAt: sql`clock_timestamp()` })
    .where(eq(sheetRows.id, copy.id));
  await recordEvents(transaction, [
    {
      kind: 'lead_left_list',
      workspaceId,
      sheetId: targetSheetId,
      rowIds: [copy.id],
      ...(cause === undefined ? {} : { cause }),
    },
  ]);
  return 'taken_out';
}
