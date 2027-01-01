import type { Lead, LeadCell } from '@swift-wing/shared';
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { attempts, enrichedCells, lookups, runCells } from '../schema/index.ts';
import { currentStatus } from './lead-filters.ts';
import type { LiveColumn, SheetReference } from './lead-filters.ts';
import { listLatestSignals } from './signal-feed.ts';

export type NumberedRow = { id: string; number: number; values: Record<string, string> };

type Tried = { outcome: string | null; reason: string | null };
type HeldCell = { status: string; sendCount: number };
type EnrichedState = { status: string | null; isEdited: boolean; tried: readonly Tried[] };

const repeatedSend = 2;
const inputReasons = ['name', 'company', 'domain', 'instagram', 'tiktok', 'linkedin_url'] as const;
const notRun: LeadCell = { status: 'not_run', reason: null, tryNumber: null, isTyped: false };

function describeHeld({ sendCount, status }: HeldCell): Partial<LeadCell> | undefined {
  if (status === 'queued') {
    return { status: 'queued' };
  }
  if (status !== 'running') {
    return undefined;
  }
  return sendCount >= repeatedSend
    ? { status: 'trying_again', tryNumber: sendCount }
    : { status: 'looking_up' };
}

function describeSkipped(tried: readonly Tried[]): Partial<LeadCell> {
  if (tried.some(({ outcome }) => outcome === 'over_row_limit')) {
    return { status: 'capped' };
  }
  const reason = inputReasons.find((input) => tried.some((attempt) => attempt.reason === input));
  return { status: 'missing_input', reason: reason ?? 'company' };
}

function describeResult({ status, tried }: EnrichedState): Partial<LeadCell> {
  switch (status) {
    case 'not_found':
      return { status: 'no_match' };
    case 'error': {
      const reason = tried.findLast(({ outcome }) => outcome === 'failed')?.reason;
      return { status: 'failed', reason: reason === 'timed_out' ? 'timed_out' : 'failed' };
    }
    case 'skipped':
      return describeSkipped(tried);
    default:
      return {};
  }
}

function describeCell(
  value: string | undefined,
  held: HeldCell | undefined,
  enriched: EnrichedState | undefined,
): LeadCell {
  const isTyped = enriched?.isEdited ?? false;
  const active = held === undefined ? undefined : describeHeld(held);
  if (active !== undefined) {
    return { ...notRun, ...active, isTyped };
  }
  if (value !== undefined && value !== '') {
    return { ...notRun, status: 'found', isTyped };
  }
  return { ...notRun, ...(enriched === undefined ? {} : describeResult(enriched)), isTyped };
}

function listHeldCells(database: Database, rowIds: string[]) {
  const sendCount = sql`coalesce((select max(${lookups.sendCount}) from ${lookups}
    where ${lookups.ownerRowId} = ${runCells.rowId} and ${lookups.runId} = ${runCells.runId}
      and ${lookups.status} = 'in_progress'), 0)`;
  return database
    .select({
      rowId: runCells.rowId,
      columnId: runCells.heldColumnId,
      status: runCells.status,
      sendCount: sql`(${sendCount})`.mapWith(Number),
    })
    .from(runCells)
    .where(and(inArray(runCells.rowId, rowIds), isNotNull(runCells.heldColumnId)));
}

function listResults(database: Database, rowIds: string[]) {
  return database
    .select({
      rowId: enrichedCells.rowId,
      columnId: enrichedCells.columnId,
      runId: enrichedCells.runId,
      status: sql`(${currentStatus})`.mapWith((status: unknown) => String(status)),
      isEdited: sql`${enrichedCells.editedAt} is not null`.mapWith(Boolean),
    })
    .from(enrichedCells)
    .where(inArray(enrichedCells.rowId, rowIds));
}

async function listTried(
  database: Database,
  results: readonly { rowId: string; runId: string | null; status: string | null }[],
) {
  const unanswered = results.flatMap(({ rowId, runId, status }) =>
    runId !== null && (status === 'error' || status === 'skipped')
      ? [and(eq(attempts.runId, runId), eq(attempts.rowId, rowId))]
      : [],
  );
  if (unanswered.length === 0) {
    return [];
  }
  return database
    .select({
      runId: attempts.runId,
      rowId: attempts.rowId,
      outcome: attempts.outcome,
      reason: attempts.reason,
    })
    .from(attempts)
    .innerJoin(
      runCells,
      and(
        eq(runCells.runId, attempts.runId),
        eq(runCells.rowId, attempts.rowId),
        eq(runCells.pass, attempts.pass),
      ),
    )
    .where(or(...unanswered))
    .orderBy(attempts.position);
}

function listRowCosts(database: Database, rowIds: string[]) {
  return database
    .select({ rowId: lookups.ownerRowId, micros: sql`sum(${lookups.costMicros})`.mapWith(Number) })
    .from(lookups)
    .where(and(inArray(lookups.ownerRowId, rowIds), isNotNull(lookups.costMicros)))
    .groupBy(lookups.ownerRowId);
}

const cellKey = (rowId: string, columnId: string | null) => `${rowId} ${String(columnId)}`;

export async function describeLeads(
  database: Database,
  {
    columns,
    rows,
    ...reference
  }: SheetReference & { columns: readonly LiveColumn[]; rows: readonly NumberedRow[] },
): Promise<Lead[]> {
  if (rows.length === 0) {
    return [];
  }
  const rowIds = rows.map(({ id }) => id);
  const [heldCells, results, costs, signals] = await Promise.all([
    listHeldCells(database, rowIds),
    listResults(database, rowIds),
    listRowCosts(database, rowIds),
    listLatestSignals(database, { ...reference, rowIds }),
  ]);
  const triedByCell = Map.groupBy(await listTried(database, results), ({ rowId, runId }) =>
    cellKey(rowId, runId),
  );
  const heldByCell = new Map(
    heldCells.map((cell) => [cellKey(cell.rowId, cell.columnId), cell] as const),
  );
  const resultByCell = new Map(
    results.map(
      (cell) =>
        [
          cellKey(cell.rowId, cell.columnId),
          { ...cell, tried: triedByCell.get(cellKey(cell.rowId, cell.runId)) ?? [] },
        ] as const,
    ),
  );
  const signalByRow = new Map(signals.map(({ rowId, ...signal }) => [rowId, signal] as const));
  const costByRow = new Map(costs.map(({ micros, rowId }) => [rowId, micros] as const));
  const enrichedColumns = columns.filter(({ kind }) => kind === 'waterfall');
  return rows.map(({ id, number, values }) => ({
    id,
    number,
    values: Object.fromEntries(
      columns.flatMap(({ key }) => {
        const value = values[String(key)];
        return value === undefined ? [] : [[String(key), value]];
      }),
    ),
    cells: Object.fromEntries(
      enrichedColumns.map((column) => {
        const key = cellKey(id, column.id);
        const value = values[String(column.key)];
        return [
          String(column.key),
          describeCell(value, heldByCell.get(key), resultByCell.get(key)),
        ];
      }),
    ),
    costMicros: costByRow.get(id) ?? null,
    latestSignal: signalByRow.get(id) ?? null,
  }));
}
