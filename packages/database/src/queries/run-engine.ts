import type { PreparedInput } from '@swift-wing/enrichment';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  attempts,
  lookups,
  runCells,
  runs,
  sheetRows,
  sheets,
  waterfallSteps,
  waterfallVersions,
} from '../schema/index.ts';
import type { AttemptKey } from './cells.ts';
import type { RunReference } from './run-reference.ts';
import { ownsRun } from './run-reference.ts';
import { changeRunStatus } from './run-status.ts';

type RowReference = RunReference & { rowId: string };

export async function readRun(database: Pick<Database, 'select'>, reference: RunReference) {
  const [run] = await database
    .select({ status: runs.status, revision: runs.revision, pauseReason: runs.pauseReason })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(ownsRun(reference));
  return run;
}

export function beginRun(database: Database, reference: RunReference): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const run = await readRun(transaction, reference);
    if (run?.status !== 'starting') {
      return false;
    }
    const isStarted = await changeRunStatus(transaction, {
      ...reference,
      revision: run.revision,
      from: 'starting',
      to: 'running',
    });
    if (isStarted) {
      const inRun = eq(runCells.runId, reference.runId);
      await transaction
        .update(runCells)
        .set({ status: 'queued', changedAt: sql`clock_timestamp()` })
        .where(and(inRun, eq(runCells.status, 'running')));
      await transaction
        .update(runCells)
        .set({ neededMicros: null })
        .where(and(inRun, isNotNull(runCells.neededMicros)));
    }
    return isStarted;
  });
}

export async function listUsableSteps(database: Pick<Database, 'select'>, runId: string) {
  return database
    .select({
      position: waterfallSteps.position,
      endpointId: waterfallSteps.endpointId,
      priceMicros: waterfallSteps.priceMicros,
    })
    .from(runs)
    .innerJoin(waterfallSteps, eq(waterfallSteps.versionId, runs.versionId))
    .where(
      and(
        eq(runs.id, runId),
        eq(waterfallSteps.enabled, true),
        sql`${waterfallSteps.endpointId} <> all(${runs.skippedEndpointIds})`,
      ),
    )
    .orderBy(asc(waterfallSteps.position));
}

async function findAttempt(
  database: Pick<Database, 'select'>,
  { runId, rowId, pass, position }: AttemptKey,
) {
  const [attempt] = await database
    .select({
      lookupId: attempts.lookupId,
      lookupStatus: lookups.status,
      outcome: attempts.outcome,
      reason: attempts.reason,
    })
    .from(attempts)
    .leftJoin(lookups, eq(lookups.id, attempts.lookupId))
    .where(
      and(
        eq(attempts.runId, runId),
        eq(attempts.rowId, rowId),
        eq(attempts.pass, pass),
        eq(attempts.position, position),
      ),
    );
  return attempt ?? null;
}

export async function findLookupInput(database: Database, key: AttemptKey) {
  const { runId, rowId, pass, position } = key;
  const spent = database
    .select({ micros: sql`coalesce(sum(${lookups.costMicros}), 0)` })
    .from(lookups)
    .where(and(eq(lookups.runId, runId), eq(lookups.ownerRowId, rowId), eq(lookups.pass, pass)));
  const [[found], attempt] = await Promise.all([
    database
      .select({
        inputs: runCells.inputs,
        output: waterfallVersions.output,
        rowLimitMicros: waterfallVersions.rowLimitMicros,
        endpointId: waterfallSteps.endpointId,
        priceMicros: waterfallSteps.priceMicros,
        requireVerified: waterfallSteps.requireVerified,
        spentMicros: sql`(${spent})`.mapWith(Number),
        isDeleted: sql`${sheetRows.deletedAt} is not null`.mapWith(Boolean),
        isSkipped: sql`${waterfallSteps.endpointId} = any(${runs.skippedEndpointIds})`.mapWith(
          Boolean,
        ),
      })
      .from(runCells)
      .innerJoin(sheetRows, eq(sheetRows.id, runCells.rowId))
      .innerJoin(runs, eq(runs.id, runCells.runId))
      .innerJoin(sheets, eq(sheets.id, runs.sheetId))
      .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
      .innerJoin(
        waterfallSteps,
        and(
          eq(waterfallSteps.versionId, waterfallVersions.id),
          eq(waterfallSteps.position, position),
        ),
      )
      .where(and(ownsRun(key), eq(runCells.rowId, rowId), eq(runCells.pass, pass))),
    findAttempt(database, key),
  ]);
  return found === undefined ? undefined : { ...found, inputs: found.inputs ?? {}, attempt };
}

export type LookupInput = NonNullable<Awaited<ReturnType<typeof findLookupInput>>>;

export async function findRowInputs(database: Database, { rowId, ...reference }: RowReference) {
  const [found] = await database
    .select({ inputs: runCells.inputs })
    .from(runCells)
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(and(ownsRun(reference), eq(runCells.rowId, rowId)));
  return found?.inputs ?? undefined;
}

async function changeOpenCell(
  database: Database,
  { rowId, ...reference }: RowReference,
  change: (transaction: Transaction, cell: ReturnType<typeof and>) => Promise<unknown>,
) {
  await database.transaction(async (transaction) => {
    if ((await readRun(transaction, reference)) !== undefined) {
      await change(
        transaction,
        and(
          eq(runCells.runId, reference.runId),
          eq(runCells.rowId, rowId),
          eq(runCells.status, 'running'),
        ),
      );
    }
  });
}

export function saveRowInput(
  database: Database,
  { name, value, ...row }: RowReference & { name: PreparedInput; value: string },
): Promise<void> {
  return changeOpenCell(database, row, (transaction, cell) =>
    transaction
      .update(runCells)
      .set({
        inputs: sql`coalesce(${runCells.inputs}, '{}'::jsonb) || jsonb_build_object(${name}::text, ${value}::text)`,
      })
      .where(cell),
  );
}

export function requeueRow(
  database: Database,
  { neededMicros, ...row }: RowReference & { neededMicros: number | null },
): Promise<void> {
  return changeOpenCell(database, row, (transaction, cell) =>
    transaction
      .update(runCells)
      .set({ status: 'queued', neededMicros, changedAt: sql`clock_timestamp()` })
      .where(cell),
  );
}

export async function skipEndpoint(
  database: Database,
  { endpointId, ...reference }: RunReference & { endpointId: string },
): Promise<number> {
  return database.transaction(async (transaction) => {
    if ((await readRun(transaction, reference)) === undefined) {
      return 0;
    }
    await transaction
      .update(runs)
      .set({ skippedEndpointIds: sql`array_append(${runs.skippedEndpointIds}, ${endpointId})` })
      .where(
        and(eq(runs.id, reference.runId), sql`${endpointId} <> all(${runs.skippedEndpointIds})`),
      );
    return (await listUsableSteps(transaction, reference.runId)).length;
  });
}

export async function findRowAttempts(
  database: Database,
  { pass, rowId, ...reference }: RowReference & { pass: number },
) {
  const [row] = await database
    .select({ isDeleted: sql`${sheetRows.deletedAt} is not null`.mapWith(Boolean) })
    .from(runCells)
    .innerJoin(sheetRows, eq(sheetRows.id, runCells.rowId))
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(and(ownsRun(reference), eq(runCells.rowId, rowId), eq(runCells.pass, pass)));
  if (row === undefined) {
    return undefined;
  }
  const tried = await database
    .select({
      outcome: attempts.outcome,
      reason: attempts.reason,
      endpointId: lookups.endpointId,
      value: lookups.value,
    })
    .from(attempts)
    .leftJoin(lookups, eq(lookups.id, attempts.lookupId))
    .where(
      and(eq(attempts.runId, reference.runId), eq(attempts.rowId, rowId), eq(attempts.pass, pass)),
    )
    .orderBy(asc(attempts.position));
  return { ...row, attempts: tried };
}
