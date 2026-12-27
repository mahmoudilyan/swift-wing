import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { changeRunStatus, findRun, saveCellResult, startRun } from '../src/index.ts';
import { enrichedCells, runCells, runs, sheetRows } from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';
import { startRunningRun } from './running-run.ts';
import { createSheetFixture } from './sheet-fixture.ts';

const database = await openTestDatabase();

type Fixture = Awaited<ReturnType<typeof createSheetFixture>>;

const undo = new Error('Undo everything');

function fullRun({ workspaceId, versionId, rowIds }: Fixture) {
  return {
    workspaceId,
    versionId,
    columnName: 'Work email',
    kind: 'full',
    rowIds,
    spendingLimitMicros: null,
  } as const;
}

async function readRun({ workspaceId, sheetId, runId }: Fixture & { runId: string }) {
  const [run, cells, rows, enriched] = await Promise.all([
    findRun(database, { workspaceId, runId }),
    database.select().from(runCells).where(eq(runCells.runId, runId)).orderBy(runCells.ordinal),
    database.select().from(sheetRows).where(eq(sheetRows.sheetId, sheetId)).orderBy(sheetRows.id),
    database.select().from(enrichedCells).where(eq(enrichedCells.sheetId, sheetId)),
  ]);
  return { run, cells, rows, enriched };
}

test('a refused start leaves the open transaction usable', async () => {
  const busy = await startRunningRun(database);
  const free = await createSheetFixture(database);

  const results = await database.transaction(async (transaction) => [
    await startRun(transaction, fullRun(busy)),
    await startRun(transaction, { ...fullRun(free), rowIds: [] }),
    await startRun(transaction, fullRun(free)),
  ]);

  expect(results).toMatchObject([
    { status: 'cells_in_use' },
    { status: 'no_rows' },
    { status: 'started' },
  ]);
  expect(await database.$count(runs, eq(runs.sheetId, busy.sheetId))).toBe(1);
  expect(await database.$count(runs, eq(runs.sheetId, free.sheetId))).toBe(1);
});

test('undoing the open transaction undoes everything done in it', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const other = await createSheetFixture(database);
  const before = await readRun(run);
  const results: unknown[] = [];

  await expect(
    database.transaction(async (transaction) => {
      results.push(
        await startRun(transaction, fullRun(other)),
        await saveCellResult(transaction, {
          workspaceId,
          runId,
          rowId: run.rowIdAt(0),
          result: { status: 'found', value: 'ada@example.com', endpointId: 'finder' },
        }),
        await changeRunStatus(transaction, {
          workspaceId,
          runId,
          revision: 1,
          from: 'running',
          to: 'finished',
        }),
      );
      throw undo;
    }),
  ).rejects.toBe(undo);

  expect(results).toMatchObject([{ status: 'started' }, 'saved', true]);
  expect(await readRun(run)).toEqual(before);
  expect(await database.$count(runs, eq(runs.sheetId, other.sheetId))).toBe(0);
});
