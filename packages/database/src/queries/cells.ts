import {
  and,
  asc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  ne,
  notExists,
  notInArray,
  sql,
} from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  attemptOutcome,
  attempts,
  enrichedCells,
  lookups,
  runCells,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
} from '../schema/index.ts';
import { markDeleted, readTypedDate } from './agreement-marks.ts';
import { chooseTypedOrigins, withOrigin } from './cell-origins.ts';
import type { TypedOrigins } from './cell-origins.ts';
import { rememberAnswer, rememberAttempt } from './found-answers.ts';
import { phoneAddedAt } from './found-contacts.ts';
import { finishedStatuses } from './run-status.ts';
import { recordCellEvent } from './run-records.ts';

export type Attempt = typeof attempts.$inferSelect;
export type EnrichedCell = typeof enrichedCells.$inferSelect;
export type Lookup = typeof lookups.$inferSelect;
export type AttemptOutcome = (typeof attemptOutcome.enumValues)[number];

type CellKey = { workspaceId: string; runId: string; rowId: string };

export type AttemptKey = CellKey & { pass: number; position: number };

type AttemptResult = { outcome: AttemptOutcome; reason: string | null };

export type CellResult =
  | { status: 'found'; value: string; endpointId: string }
  | { status: 'not_found' | 'error' | 'skipped' };

type CellResultRequest = CellKey & { result: CellResult };

type CellEdit = { workspaceId: string; rowId: string; columnId: string; value: string | null };

export type CellEditResult =
  { status: 'saved'; isDateDeleted: boolean } | { status: 'not_found' | 'not_a_date' };

export const doNotContactReason = 'do_not_contact';

const skippedOutcomes: readonly AttemptOutcome[] = ['missing_input', 'over_row_limit'];

export function listEnrichedCells(
  database: Database,
  {
    workspaceId,
    sheetId,
    rowIds,
  }: { workspaceId: string; sheetId: string; rowIds: readonly string[] },
) {
  return database
    .select(getTableColumns(enrichedCells))
    .from(enrichedCells)
    .innerJoin(sheets, eq(sheets.id, enrichedCells.sheetId))
    .where(
      and(
        eq(enrichedCells.sheetId, sheetId),
        eq(sheets.workspaceId, workspaceId),
        inArray(enrichedCells.rowId, [...rowIds]),
      ),
    )
    .orderBy(asc(enrichedCells.rowId), asc(enrichedCells.columnId));
}

export function listAttempts(
  database: Database,
  { workspaceId, runId, rowId }: { workspaceId: string; runId: string; rowId: string },
) {
  return database
    .select({ attempt: getTableColumns(attempts), lookup: getTableColumns(lookups) })
    .from(attempts)
    .innerJoin(runs, eq(runs.id, attempts.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .leftJoin(lookups, and(eq(lookups.runId, attempts.runId), eq(lookups.id, attempts.lookupId)))
    .where(
      and(
        eq(attempts.runId, runId),
        eq(attempts.rowId, rowId),
        eq(sheets.workspaceId, workspaceId),
      ),
    )
    .orderBy(asc(attempts.pass), asc(attempts.position));
}

export async function hasCell(
  database: Pick<Database, 'select'>,
  { workspaceId, runId, rowId }: CellKey,
) {
  const [cell] = await database
    .select({ rowId: runCells.rowId })
    .from(runCells)
    .innerJoin(sheets, eq(sheets.id, runCells.sheetId))
    .where(
      and(
        eq(runCells.runId, runId),
        eq(runCells.rowId, rowId),
        eq(sheets.workspaceId, workspaceId),
      ),
    );
  return cell !== undefined;
}

async function shareRun(transaction: Transaction, runId: string) {
  await transaction.select({ id: runs.id }).from(runs).where(eq(runs.id, runId)).for('key share');
}

function saveSkippedStep(
  transaction: Transaction,
  { runId, rowId, pass, position }: AttemptKey,
  result: AttemptResult,
) {
  const askedLookup = transaction
    .select({ id: lookups.id })
    .from(lookups)
    .where(and(eq(lookups.id, attempts.lookupId), ne(lookups.status, 'waiting')));
  return transaction
    .insert(attempts)
    .values({ runId, rowId, pass, position, ...result })
    .onConflictDoUpdate({
      target: [attempts.runId, attempts.rowId, attempts.pass, attempts.position],
      set: { ...result, lookupId: null, reused: false },
      setWhere: notExists(askedLookup),
    });
}

function saveTriedStep(
  transaction: Transaction,
  { runId, rowId, pass, position }: AttemptKey,
  result: AttemptResult,
) {
  return transaction
    .update(attempts)
    .set(result)
    .where(
      and(
        eq(attempts.runId, runId),
        eq(attempts.rowId, rowId),
        eq(attempts.pass, pass),
        eq(attempts.position, position),
        isNotNull(attempts.lookupId),
      ),
    );
}

export function saveAttemptOutcome(
  database: Database,
  { outcome, reason, ...attempt }: AttemptKey & { outcome: AttemptOutcome; reason?: string },
) {
  const isSkipped = skippedOutcomes.includes(outcome) || reason === doNotContactReason;
  const saveStep = isSkipped ? saveSkippedStep : saveTriedStep;
  return database.transaction(async (transaction) => {
    if (isSkipped) {
      await shareRun(transaction, attempt.runId);
    }
    if (!(await hasCell(transaction, attempt))) {
      return false;
    }
    const { rowCount } = await saveStep(transaction, attempt, { outcome, reason: reason ?? null });
    if (outcome === 'accepted') {
      await rememberAttempt(transaction, attempt);
    }
    return rowCount === 1;
  });
}

async function lockRow(transaction: Transaction, rowId: string) {
  await transaction
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.id, rowId))
    .for('no key update');
}

async function writeValue(
  transaction: Transaction,
  rowId: string,
  {
    key,
    value,
    origins,
    deletedOn = null,
    isNewPhone = false,
  }: TypedOrigins & { key: number; value: string | null; deletedOn?: string | null },
) {
  const name = sql`${String(key)}::text`;
  const values =
    value === null
      ? sql`${sheetRows.values} - ${name}`
      : sql`${sheetRows.values} || jsonb_build_object(${name}, ${value}::text)`;
  await transaction
    .update(sheetRows)
    .set({
      ...{ values, origins, updatedAt: sql`clock_timestamp()` },
      ...(isNewPhone ? { phoneTypedAt: sql`clock_timestamp()` } : {}),
      ...(deletedOn === null ? {} : markDeleted(deletedOn)),
    })
    .where(
      and(
        eq(sheetRows.id, rowId),
        sql`(${sheetRows.values}, ${sheetRows.origins}) is distinct from (${values}, ${origins})`,
      ),
    );
}

async function findHeldCell(transaction: Transaction, { workspaceId, runId, rowId }: CellKey) {
  const [cell] = await transaction
    .select({
      kind: runs.kind,
      sheetId: runCells.sheetId,
      column: { id: sheetColumns.id, key: sheetColumns.key },
      isEdited:
        sql`${enrichedCells.editedAt} is not null and ${enrichedCells.editedAt} is distinct from ${runCells.editedAt}`.mapWith(
          Boolean,
        ),
    })
    .from(runCells)
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .innerJoin(sheets, eq(sheets.id, runCells.sheetId))
    .leftJoin(
      sheetColumns,
      and(eq(sheetColumns.id, runCells.heldColumnId), isNull(sheetColumns.deletedAt)),
    )
    .leftJoin(
      enrichedCells,
      and(
        eq(enrichedCells.rowId, runCells.rowId),
        eq(enrichedCells.columnId, runCells.heldColumnId),
      ),
    )
    .where(
      and(
        eq(runCells.runId, runId),
        eq(runCells.rowId, rowId),
        eq(sheets.workspaceId, workspaceId),
        notInArray(runs.status, [...finishedStatuses]),
      ),
    );
  return cell;
}

async function updateRunCell(
  transaction: Transaction,
  { runId, rowId, result: { status } }: CellResultRequest,
) {
  const { rowCount } = await transaction
    .update(runCells)
    .set({ status, changedAt: sql`clock_timestamp()` })
    .where(and(eq(runCells.runId, runId), eq(runCells.rowId, rowId), ne(runCells.status, status)));
  return rowCount === 1;
}

async function updateEnrichedCell(
  transaction: Transaction,
  { runId, rowId, result }: CellResultRequest,
  { sheetId, columnId }: { sheetId: string; columnId: string },
) {
  const source =
    result.status === 'found'
      ? { valueRunId: runId, valueEndpointId: result.endpointId, editedAt: null }
      : {};
  const state = {
    status: result.status,
    runId,
    ...source,
    updatedAt: sql`clock_timestamp()`,
  };
  const { status, valueEndpointId } = enrichedCells;
  await transaction
    .insert(enrichedCells)
    .values({ sheetId, rowId, columnId, ...state })
    .onConflictDoUpdate({
      target: [enrichedCells.rowId, enrichedCells.columnId],
      set: state,
      setWhere: sql`(${status}, ${enrichedCells.runId}, ${valueEndpointId}) is distinct from
        (excluded.status, excluded.run_id, coalesce(excluded.value_endpoint_id, ${valueEndpointId}))`,
    });
}

export function saveCellResult(
  database: Database | Transaction,
  request: CellResultRequest,
): Promise<'saved' | 'kept_edit' | 'not_held'> {
  const { workspaceId, runId, rowId, result } = request;
  return database.transaction(async (transaction) => {
    await shareRun(transaction, runId);
    if (result.status === 'found') {
      const { endpointId, value } = result;
      await rememberAnswer(transaction, { workspaceId, runId, rowId, value, endpointId });
    }
    await lockRow(transaction, rowId);
    const cell = await findHeldCell(transaction, request);
    if (cell === undefined || (cell.kind === 'full' && cell.column === null)) {
      return 'not_held';
    }
    const isNew = await updateRunCell(transaction, request);
    if (cell.column === null) {
      return 'saved';
    }
    if (cell.isEdited) {
      return 'kept_edit';
    }
    if (result.status === 'found') {
      const { key } = cell.column;
      const origins = withOrigin(key, result.endpointId);
      await writeValue(transaction, rowId, { key, value: result.value, origins });
    }
    await updateEnrichedCell(transaction, request, {
      sheetId: cell.sheetId,
      columnId: cell.column.id,
    });
    if (isNew) {
      await recordCellEvent(transaction, { runId, rowId, status: result.status });
    }
    return 'saved';
  });
}

async function findEditedColumn(
  transaction: Transaction,
  { workspaceId, rowId, columnId }: CellEdit,
) {
  const [column] = await transaction
    .select({
      sheetId: sheetColumns.sheetId,
      key: sheetColumns.key,
      kind: sheetColumns.kind,
      field: sheetColumns.field,
      values: sheetRows.values,
      origins: sheetRows.origins,
      phoneAddedAt,
    })
    .from(sheetRows)
    .innerJoin(sheets, eq(sheets.id, sheetRows.sheetId))
    .innerJoin(sheetColumns, eq(sheetColumns.sheetId, sheetRows.sheetId))
    .where(
      and(
        eq(sheetRows.id, rowId),
        eq(sheetColumns.id, columnId),
        eq(sheets.workspaceId, workspaceId),
        isNull(sheetRows.deletedAt),
        isNull(sheetColumns.deletedAt),
        isNull(sheets.deletedAt),
      ),
    );
  return column;
}

async function markEdited(
  transaction: Transaction,
  { rowId, columnId }: CellEdit,
  sheetId: string,
) {
  const state = {
    valueRunId: null,
    valueEndpointId: null,
    editedAt: sql`clock_timestamp()`,
    updatedAt: sql`clock_timestamp()`,
  };
  await transaction
    .insert(enrichedCells)
    .values({ sheetId, rowId, columnId, ...state })
    .onConflictDoUpdate({ target: [enrichedCells.rowId, enrichedCells.columnId], set: state });
}

function readTyped(
  { field, key, values }: NonNullable<Awaited<ReturnType<typeof findEditedColumn>>>,
  value: string | null,
) {
  return field === 'agreed_to_ads_on'
    ? readTypedDate(values[key] ?? '', value)
    : { value, deletedOn: null, isDateDeleted: false };
}

export function editCell(database: Database, edit: CellEdit): Promise<CellEditResult> {
  return database.transaction(async (transaction): Promise<CellEditResult> => {
    await lockRow(transaction, edit.rowId);
    const column = await findEditedColumn(transaction, edit);
    if (column === undefined) {
      return { status: 'not_found' };
    }
    const typed = readTyped(column, edit.value);
    if (typed === undefined) {
      return { status: 'not_a_date' };
    }
    const { workspaceId, rowId } = edit;
    const { deletedOn, isDateDeleted, value } = typed;
    const origins = await chooseTypedOrigins(transaction, {
      ...{ ...column, workspaceId, column, value },
    });
    await writeValue(transaction, rowId, { ...origins, key: column.key, value, deletedOn });
    if (column.kind === 'waterfall') {
      await markEdited(transaction, edit, column.sheetId);
    }
    return { status: 'saved', isDateDeleted };
  });
}
