import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  changeRunStatus,
  editCell,
  findSheetPage,
  listAttempts,
  listEnrichedCells,
  listRunCells,
  saveAttemptOutcome,
  saveCellResult,
  startRun,
} from '../src/index.ts';
import type { CellResult, StartRunInput } from '../src/index.ts';
import { attempts, runCells, runs, sheetColumns, sheetRows, sheets } from '../src/schema/index.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { startRunningRun } from './running-run.ts';
import { createSheetFixture } from './sheet-fixture.ts';

const database = await openTestDatabase();

type Fixture = Awaited<ReturnType<typeof createSheetFixture>>;
type StartedRun = Fixture & { runId: string };

const found = { status: 'found', value: 'ada@example.com', endpointId: 'finder' } as const;

function rowIdAt({ rowIds }: Fixture, rowIndex: number) {
  const rowId = rowIds[rowIndex];
  if (rowId === undefined) {
    throw new Error(`The sheet has no row ${rowIndex}`);
  }
  return rowId;
}

async function startAnother(
  fixture: Fixture,
  kind: StartRunInput['kind'] = 'full',
): Promise<StartedRun> {
  const { workspaceId, versionId, rowIds } = fixture;
  const result = await startRun(database, {
    workspaceId,
    versionId,
    columnName: 'Work email',
    kind,
    rowIds,
    spendingLimitMicros: null,
  });
  if (result.status !== 'started') {
    throw new Error(`The run did not start: ${result.status}`);
  }
  const { runId } = result;
  await changeRunStatus(database, {
    workspaceId,
    runId,
    revision: 0,
    from: 'starting',
    to: 'running',
  });
  return { ...fixture, runId };
}

function finish({ workspaceId, runId }: StartedRun) {
  return changeRunStatus(database, {
    workspaceId,
    runId,
    revision: 1,
    from: 'running',
    to: 'finished',
  });
}

function pause({ workspaceId, runId }: StartedRun) {
  return changeRunStatus(database, {
    workspaceId,
    runId,
    revision: 1,
    from: 'running',
    to: 'paused',
    pauseReason: 'spending_limit',
  });
}

function save(run: StartedRun, result: CellResult = found, rowIndex = 0) {
  const { workspaceId, runId } = run;
  return saveCellResult(database, { workspaceId, runId, rowId: rowIdAt(run, rowIndex), result });
}

function edit(fixture: Fixture, value: string | null, columnId = fixture.emailColumnId) {
  const { workspaceId } = fixture;
  return editCell(database, { workspaceId, rowId: rowIdAt(fixture, 0), columnId, value });
}

async function readSheet({ workspaceId, sheetId, rowIds }: Fixture) {
  const [rows, enriched] = await Promise.all([
    database
      .select({ id: sheetRows.id, values: sheetRows.values, updatedAt: sheetRows.updatedAt })
      .from(sheetRows)
      .where(eq(sheetRows.sheetId, sheetId))
      .orderBy(sheetRows.position),
    listEnrichedCells(database, { workspaceId, sheetId, rowIds }),
  ]);
  return { rows, enriched };
}

async function readRow(run: StartedRun) {
  const [{ rows, enriched }, cells] = await Promise.all([
    readSheet(run),
    listRunCells(database, run),
  ]);
  const rowId = rowIdAt(run, 0);
  return {
    row: rows.find(({ id }) => id === rowId),
    enriched: enriched.find((cell) => cell.rowId === rowId),
    cell: cells.find((cell) => cell.rowId === rowId),
  };
}

function startRepeats() {
  return Promise.all(
    Array.from({ length: 20 }, async () => {
      const run = await startRunningRun(database, { rowCount: 25 });
      await database
        .update(runCells)
        .set({ status: 'running' })
        .where(eq(runCells.runId, run.runId));
      return run;
    }),
  );
}

async function whileRowIsLocked<Result>(
  fixture: Fixture,
  action: (transaction: Pick<typeof database, 'update'>) => Promise<Result>,
) {
  return database.transaction(async (transaction) => {
    await transaction
      .select({ id: sheetRows.id })
      .from(sheetRows)
      .where(eq(sheetRows.id, rowIdAt(fixture, 0)))
      .for('update');
    return action(transaction);
  });
}

async function changeWhileSaving<Change>(
  run: StartedRun,
  repeat: number,
  change: (run: StartedRun) => Promise<Change>,
) {
  const savesBefore = repeat % 2 === 0 ? 0 : 12;
  const saveRow = (_: string, index: number) => save(run, found, index);
  const saveLater = (_: string, index: number) => save(run, found, savesBefore + index);
  const [before, changed, after] = await Promise.all([
    Promise.all(run.rowIds.slice(0, savesBefore).map(saveRow)),
    change(run),
    Promise.all(run.rowIds.slice(savesBefore).map(saveLater)),
  ]);
  return { changed, results: [...before, ...after] };
}

test('saves a found value', async () => {
  const run = await startRunningRun(database);
  const before = await readRow(run);

  expect(await save(run)).toBe('saved');

  const after = await readRow(run);
  expect(after.row?.values).toEqual({ '1': found.value, '2': 'example-1.com' });
  expect(after.enriched).toMatchObject({
    status: 'found',
    runId: run.runId,
    valueRunId: run.runId,
    valueEndpointId: 'finder',
    editedAt: null,
  });
  expect(after.cell?.status).toBe('found');
  expect(after.cell?.changedAt.getTime()).toBeGreaterThan(before.cell?.changedAt.getTime() ?? 0);
  expect(after.row?.updatedAt.getTime()).toBeGreaterThan(before.row?.updatedAt.getTime() ?? 0);

  expect(await save(run)).toBe('saved');
  expect(await readRow(run)).toEqual(after);
});

test('keeps the old value when a later run finds nothing', async () => {
  const first = await startRunningRun(database);
  await save(first);
  await finish(first);

  for (const status of ['not_found', 'error'] as const) {
    const later = await startAnother(first);
    expect(await save(later, { status })).toBe('saved');

    const { row, enriched, cell } = await readRow(later);
    expect(row?.values['1']).toBe(found.value);
    expect(enriched).toMatchObject({
      status,
      runId: later.runId,
      valueRunId: first.runId,
      valueEndpointId: 'finder',
    });
    expect(cell?.status).toBe(status);
    await finish(later);
  }
});

test('a typed value always wins', async () => {
  const { workspaceId, sheetId, emailColumnId, rowIds, runId } = await startRunningRun(database);

  await Promise.all(
    rowIds.flatMap((rowId) => [
      editCell(database, { workspaceId, rowId, columnId: emailColumnId, value: 'typed' }),
      saveCellResult(database, { workspaceId, runId, rowId, result: found }),
    ]),
  );

  const sheet = await findSheetPage(database, { workspaceId, sheetId, page: 1, pageSize: 20 });
  expect(sheet?.rows.map((row) => row.values['1'])).toEqual(rowIds.map(() => 'typed'));
});

test('a result that waited for an edit keeps the edit', async () => {
  const run = await startRunningRun(database);

  const pending = await whileRowIsLocked(run, async () => {
    const edited = edit(run, 'typed');
    await waitForLockWaits(database, 1);
    const saved = save(run);
    await waitForLockWaits(database, 2);
    return { results: Promise.all([edited, saved]) };
  });

  expect(await pending.results).toEqual([true, 'kept_edit']);
  const { row, enriched } = await readRow(run);
  expect(row?.values['1']).toBe('typed');
  expect(enriched).toMatchObject({ status: null, valueEndpointId: null });
  expect(enriched?.editedAt).toBeInstanceOf(Date);
});

test('keeps a cell the user cleared during the run', async () => {
  const run = await startRunningRun(database);

  expect(await edit(run, null)).toBe(true);
  expect(await save(run)).toBe('kept_edit');

  const { row, cell } = await readRow(run);
  expect(row?.values).toEqual({ '2': 'example-1.com' });
  expect(cell?.status).toBe('found');
});

test('replaces a value typed before the run', async () => {
  const fixture = await createSheetFixture(database);
  await edit(fixture, 'typed');
  const run = await startAnother(fixture);

  expect(await save(run)).toBe('saved');
  const saved = await readRow(run);
  expect(saved.row?.values['1']).toBe(found.value);
  expect(saved.enriched).toMatchObject({ valueEndpointId: 'finder', editedAt: null });

  expect(await save(run)).toBe('saved');
  expect(await readRow(run)).toEqual(saved);
});

test('keeps a value typed again during the run', async () => {
  const fixture = await createSheetFixture(database);
  await edit(fixture, 'typed');
  const run = await startAnother(fixture);
  await edit(run, 'typed again');

  expect(await save(run)).toBe('kept_edit');
  expect((await readRow(run)).row?.values['1']).toBe('typed again');
});

test('a failed run leaves a typed value protected', async () => {
  const fixture = await createSheetFixture(database);
  await edit(fixture, 'typed');
  const before = await readSheet(fixture);
  const run = await startAnother(fixture);

  expect(await save(run, { status: 'error' })).toBe('saved');

  const { row, enriched } = await readRow(run);
  expect(row).toEqual(before.rows[0]);
  expect(enriched).toMatchObject({ status: 'error', runId: run.runId });
  expect(enriched?.editedAt).toBeInstanceOf(Date);
  expect(enriched?.editedAt).toEqual(before.enriched[0]?.editedAt);
});

test('editing removes the provider from the cell', async () => {
  const run = await startRunningRun(database);
  await save(run);

  expect(await edit(run, 'typed')).toBe(true);

  const { row, enriched } = await readRow(run);
  expect(row?.values['1']).toBe('typed');
  expect(enriched).toMatchObject({
    status: 'found',
    runId: run.runId,
    valueRunId: null,
    valueEndpointId: null,
  });
  expect(enriched?.editedAt).toBeInstanceOf(Date);
});

test('editing an ordinary column creates no enriched cell', async () => {
  const fixture = await createSheetFixture(database);

  expect(await edit(fixture, 'typed.com', fixture.domainColumnId)).toBe(true);

  const { rows, enriched } = await readSheet(fixture);
  expect(rows.map(({ values }) => values)).toEqual([
    { '2': 'typed.com' },
    { '2': 'example-2.com' },
    { '2': 'example-3.com' },
    { '2': 'example-4.com' },
    { '2': 'example-5.com' },
  ]);
  expect(enriched).toEqual([]);
});

test('pausing while 25 results arrive never fails', async () => {
  for (const [repeat, run] of (await startRepeats()).entries()) {
    const { changed, results } = await changeWhileSaving(run, repeat, pause);

    expect(changed).toBe(true);
    expect(results).toEqual(run.rowIds.map(() => 'saved'));
    const cells = await listRunCells(database, run);
    expect(cells.map(({ status }) => status)).toEqual(run.rowIds.map(() => 'found'));
  }
});

test('finishing while 25 results arrive writes nothing late', async () => {
  for (const [repeat, run] of (await startRepeats()).entries()) {
    const { changed, results } = await changeWhileSaving(run, repeat, finish);

    expect(changed).toBe(true);
    expect(results.filter((result) => result !== 'saved' && result !== 'not_held')).toEqual([]);
    const { rows } = await readSheet(run);
    expect(rows.map(({ values }) => values['1'])).toEqual(
      results.map((result) => (result === 'saved' ? found.value : undefined)),
    );
  }
});

test('a result that waited for the run to finish is not saved', async () => {
  const run = await startRunningRun(database);
  const before = await readSheet(run);

  const pending = await database.transaction(async (transaction) => {
    await transaction
      .select({ id: runs.id })
      .from(runs)
      .where(eq(runs.id, run.runId))
      .for('update');
    const finished = finish(run);
    await waitForLockWaits(database, 1);
    const saved = save(run);
    await waitForLockWaits(database, 2);
    return { results: Promise.all([finished, saved]) };
  });

  expect(await pending.results).toEqual([true, 'not_held']);
  expect(await readSheet(run)).toEqual(before);
});

test.each([
  ['sheet', sheets, ({ sheetId }: Fixture) => eq(sheets.id, sheetId)],
  ['row', sheetRows, (fixture: Fixture) => eq(sheetRows.id, rowIdAt(fixture, 0))],
  ['column', sheetColumns, ({ emailColumnId }: Fixture) => eq(sheetColumns.id, emailColumnId)],
] as const)('editing a deleted %s does nothing', async (_, table, isDeleted) => {
  const fixture = await createSheetFixture(database);
  await database.update(table).set({ deletedAt: new Date() }).where(isDeleted(fixture));
  const before = await readSheet(fixture);

  expect(await edit(fixture, 'typed')).toBe(false);
  expect(await readSheet(fixture)).toEqual(before);
});

test('an edit that waited while its row was deleted does nothing', async () => {
  const fixture = await createSheetFixture(database);
  const before = await readSheet(fixture);

  const pending = await whileRowIsLocked(fixture, async (transaction) => {
    const edited = edit(fixture, 'typed');
    await waitForLockWaits(database, 1);
    await transaction
      .update(sheetRows)
      .set({ deletedAt: new Date() })
      .where(eq(sheetRows.id, rowIdAt(fixture, 0)));
    return { edited };
  });

  expect(await pending.edited).toBe(false);
  expect(await readSheet(fixture)).toEqual(before);
});

test('a run that has ended cannot write', async () => {
  const run = await startRunningRun(database);
  await save(run);
  await finish(run);
  const before = await readRow(run);

  expect(await save(run, { ...found, value: 'late@example.com' })).toBe('not_held');
  expect(await readRow(run)).toEqual(before);
});

test('a test run never changes the sheet', async () => {
  const fixture = await createSheetFixture(database);
  await edit(fixture, 'typed');
  const before = await readSheet(fixture);
  const run = await startAnother(fixture, 'test');

  expect(await save(run)).toBe('saved');

  expect((await readRow(run)).cell?.status).toBe('found');
  expect(await readSheet(run)).toEqual(before);
});

test('records skipped steps', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: rowIdAt(run, 0), pass: 1 };
  const lookupId = await run.send(0, { position: 2 });
  const skipped = { ...row, position: 1, outcome: 'missing_input', reason: 'domain' } as const;

  expect(await saveAttemptOutcome(database, skipped)).toBe(true);
  expect(await saveAttemptOutcome(database, skipped)).toBe(true);
  expect(await saveAttemptOutcome(database, { ...row, position: 2, outcome: 'accepted' })).toBe(
    true,
  );
  expect(await saveAttemptOutcome(database, { ...row, position: 3, outcome: 'accepted' })).toBe(
    false,
  );

  const tried = await listAttempts(database, row);
  expect(tried.map(({ attempt }) => attempt)).toMatchObject([
    { position: 1, lookupId: null, outcome: 'missing_input', reason: 'domain' },
    { position: 2, lookupId, outcome: 'accepted', reason: null },
  ]);
});

test('an outcome never contradicts how the step was tried', async () => {
  const run = await startRunningRun(database);
  const { workspaceId, runId } = run;
  const row = { workspaceId, runId, rowId: rowIdAt(run, 0), pass: 1 };
  await run.send(0, { position: 1 });
  await saveAttemptOutcome(database, { ...row, position: 2, outcome: 'over_row_limit' });
  const before = await listAttempts(database, row);

  expect(
    await saveAttemptOutcome(database, { ...row, position: 1, outcome: 'missing_input' }),
  ).toBe(false);
  expect(await saveAttemptOutcome(database, { ...row, position: 2, outcome: 'accepted' })).toBe(
    false,
  );
  expect(await listAttempts(database, row)).toEqual(before);
});

test('ignores another workspace', async () => {
  const run = await startRunningRun(database);
  await run.send(0);
  const { workspaceId, emailColumnId } = await createSheetFixture(database);
  const stranger = { ...run, workspaceId };
  const attempt = { workspaceId, runId: run.runId, rowId: rowIdAt(run, 0), pass: 1 };
  const before = await readRow(run);

  expect(await edit(stranger, 'typed')).toBe(false);
  expect(await edit(run, 'typed', emailColumnId)).toBe(false);
  expect(await save(stranger)).toBe('not_held');
  expect(await saveAttemptOutcome(database, { ...attempt, position: 1, outcome: 'accepted' })).toBe(
    false,
  );
  expect(
    await saveAttemptOutcome(database, { ...attempt, position: 2, outcome: 'missing_input' }),
  ).toBe(false);

  expect(await readRow(run)).toEqual(before);
  const tried = await database.select().from(attempts).where(eq(attempts.runId, run.runId));
  expect(tried).toMatchObject([{ position: 1, outcome: null }]);
});
