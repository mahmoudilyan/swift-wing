import { eq } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { changeRunStatus, findRun, saveCellResult, startRun } from '../src/index.ts';
import {
  enrichedCells,
  runCells,
  runs,
  sheetColumns,
  sheetRows,
  waterfallVersions,
} from '../src/schema/index.ts';
import { countLockWaits } from './lock-waits.ts';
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

async function addPhoneWaterfall({ sheetId }: Fixture) {
  const [column] = await database
    .insert(sheetColumns)
    .values({ sheetId, key: 3, kind: 'waterfall', name: 'Phone', position: 3 })
    .returning({ id: sheetColumns.id });
  const [version] = await database
    .insert(waterfallVersions)
    .values({ sheetId, columnId: column?.id ?? null, number: 1, output: 'phone_number' })
    .returning({ id: waterfallVersions.id });
  if (version === undefined) {
    throw new Error('The waterfall was not created');
  }
  return { columnName: 'Phone', versionId: version.id };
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
        await changeRunStatus(transaction, {
          workspaceId,
          runId,
          revision: 1,
          from: 'running',
          to: 'stopping',
        }),
        await saveCellResult(transaction, {
          workspaceId,
          runId,
          rowId: run.rowIdAt(0),
          result: { status: 'found', value: 'ada@example.com', endpointId: 'finder' },
        }),
      );
      throw undo;
    }),
  ).rejects.toBe(undo);

  expect(results).toMatchObject([{ status: 'started' }, true, 'saved']);
  expect(await readRun(run)).toEqual(before);
  expect(await database.$count(runs, eq(runs.sheetId, other.sheetId))).toBe(0);
});

test('starting one run and stopping another never blocks a result for the same row', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const phone = await addPhoneWaterfall(run);
  let settled = false;

  const results = await database.transaction(async (transaction) => {
    const started = await startRun(transaction, { ...fullRun(run), ...phone });
    const saving = saveCellResult(database, {
      workspaceId,
      runId,
      rowId: run.rowIdAt(0),
      result: { status: 'found', value: 'ada@example.com', endpointId: 'finder' },
    }).finally(() => {
      settled = true;
    });
    await vi.waitFor(
      async () => {
        expect(settled || (await countLockWaits(database)) > 0).toBe(true);
      },
      { timeout: 10_000 },
    );
    const stopping = changeRunStatus(transaction, {
      workspaceId,
      runId,
      revision: 1,
      from: 'running',
      to: 'stopping',
    });
    return [started, ...(await Promise.all([stopping, saving]))];
  });

  expect(results).toMatchObject([{ status: 'started' }, true, 'saved']);
});
