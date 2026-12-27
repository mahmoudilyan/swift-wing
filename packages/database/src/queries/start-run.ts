import {
  and,
  asc,
  eq,
  exists,
  isNull,
  notInArray,
  or,
  sql,
  TransactionRollbackError,
} from 'drizzle-orm';
import type { SQLWrapper } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import type { Database, Transaction } from '../create-database.ts';
import { finishedStatuses } from './run-status.ts';
import {
  enrichedCells,
  runCells,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallInputs,
  waterfallVersions,
} from '../schema/index.ts';

export type StartRunInput = {
  workspaceId: string;
  versionId: string;
  columnName: string;
  kind: 'full' | 'test';
  rowIds: readonly string[];
  spendingLimitMicros: number | null;
};

export type StartRunResult =
  | { status: 'started'; runId: string }
  | { status: 'not_found' | 'no_rows' | 'cells_in_use' | 'input_in_use' };

type Waterfall = { sheetId: string; columnId: string | null };

async function lockWaterfall(
  transaction: Transaction,
  { workspaceId, versionId, kind }: StartRunInput,
): Promise<Waterfall | undefined> {
  await transaction
    .select({ id: sheets.id })
    .from(waterfallVersions)
    .innerJoin(sheets, eq(sheets.id, waterfallVersions.sheetId))
    .where(and(eq(waterfallVersions.id, versionId), eq(sheets.workspaceId, workspaceId)))
    .for('update', { of: sheets });
  const [waterfall] = await transaction
    .select({
      sheetId: waterfallVersions.sheetId,
      columnId: waterfallVersions.columnId,
      columnDeletedAt: sheetColumns.deletedAt,
    })
    .from(waterfallVersions)
    .innerJoin(sheets, eq(sheets.id, waterfallVersions.sheetId))
    .leftJoin(sheetColumns, eq(sheetColumns.id, waterfallVersions.columnId))
    .where(
      and(
        eq(waterfallVersions.id, versionId),
        eq(sheets.workspaceId, workspaceId),
        isNull(sheets.deletedAt),
      ),
    );
  const runnable = kind === 'test' || (waterfall?.columnId && waterfall.columnDeletedAt === null);
  return runnable ? waterfall : undefined;
}

function unfinishedFullRun(sheetId: string) {
  return and(
    eq(runs.sheetId, sheetId),
    eq(runs.kind, 'full'),
    notInArray(runs.status, [...finishedStatuses]),
  );
}

function readsColumn(transaction: Transaction, column: SQLWrapper) {
  const input = transaction
    .select({ name: waterfallInputs.name })
    .from(waterfallInputs)
    .where(
      and(
        eq(waterfallInputs.versionId, waterfallVersions.id),
        eq(waterfallInputs.columnId, column),
      ),
    );
  return or(
    exists(input),
    and(
      eq(waterfallVersions.conditionColumnId, column),
      sql`${waterfallVersions.columnId} is distinct from ${column}`,
    ),
  );
}

export async function isInputInUse(
  transaction: Transaction,
  { versionId, kind }: Pick<StartRunInput, 'versionId' | 'kind'>,
  { sheetId, columnId }: Waterfall,
) {
  const [filled] = await transaction
    .select({ id: runs.id })
    .from(runs)
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, versionId))
    .where(and(unfinishedFullRun(sheetId), readsColumn(transaction, runs.columnId)))
    .limit(1);
  if (filled !== undefined) {
    return true;
  }
  if (kind === 'test' || columnId === null) {
    return false;
  }
  const [read] = await transaction
    .select({ id: runs.id })
    .from(runs)
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .where(and(unfinishedFullRun(sheetId), readsColumn(transaction, sql`${columnId}::uuid`)))
    .limit(1);
  return read !== undefined;
}

async function insertRun(
  transaction: Transaction,
  { versionId, columnName, kind, spendingLimitMicros }: StartRunInput,
  { sheetId, columnId }: Waterfall,
) {
  const [run] = await transaction
    .insert(runs)
    .values({ sheetId, versionId, columnId, columnName, kind, spendingLimitMicros })
    .returning({ id: runs.id });
  if (run === undefined) {
    throw new Error('The run was not created');
  }
  return run.id;
}

async function insertCells(
  transaction: Transaction,
  { kind, rowIds }: StartRunInput,
  { sheetId, columnId, runId }: Waterfall & { runId: string },
) {
  const heldColumnId = kind === 'full' ? columnId : null;
  const { rowCount } = await transaction.insert(runCells).select(
    transaction
      .select({
        sheetId: sql`${sheetId}::uuid`.as('sheet_id'),
        runId: sql`${runId}::uuid`.as('run_id'),
        rowId: sheetRows.id,
        heldColumnId: sql`${heldColumnId}::uuid`.as('held_column_id'),
        ordinal: sql`chosen.ordinal::integer`.as('ordinal'),
        pass: sql`1`.as('pass'),
        status: sql`'queued'::cell_status`.as('status'),
        inputs: sql`null::jsonb`.as('inputs'),
        neededMicros: sql`null::bigint`.as('needed_micros'),
        editedAt: enrichedCells.editedAt,
        changedAt: sql`clock_timestamp()`.as('changed_at'),
      })
      .from(sql`unnest(${sql.param(rowIds)}::uuid[]) with ordinality as chosen(row_id, ordinal)`)
      .innerJoin(
        sheetRows,
        and(
          eq(sheetRows.id, sql`chosen.row_id`),
          eq(sheetRows.sheetId, sheetId),
          isNull(sheetRows.deletedAt),
        ),
      )
      .leftJoin(
        enrichedCells,
        and(
          eq(enrichedCells.rowId, sheetRows.id),
          eq(enrichedCells.columnId, sql`${columnId}::uuid`),
        ),
      )
      .orderBy(asc(sheetRows.id)),
  );
  return rowCount ?? 0;
}

function refusalFor(error: unknown): StartRunResult {
  if (error instanceof TransactionRollbackError) {
    return { status: 'no_rows' };
  }
  const cause = error instanceof Error ? error.cause : undefined;
  if (
    cause instanceof DatabaseError &&
    cause.code === '23505' &&
    cause.constraint === 'run_cells_one_unfinished_run'
  ) {
    return { status: 'cells_in_use' };
  }
  throw error;
}

export async function startRun(
  database: Database | Transaction,
  input: StartRunInput,
): Promise<StartRunResult> {
  try {
    return await database.transaction(async (transaction): Promise<StartRunResult> => {
      const waterfall = await lockWaterfall(transaction, input);
      if (waterfall === undefined) {
        return { status: 'not_found' };
      }
      if (await isInputInUse(transaction, input, waterfall)) {
        return { status: 'input_in_use' };
      }
      const runId = await insertRun(transaction, input, waterfall);
      if ((await insertCells(transaction, input, { ...waterfall, runId })) === 0) {
        transaction.rollback();
      }
      return { status: 'started', runId };
    });
  } catch (error) {
    return refusalFor(error);
  }
}
