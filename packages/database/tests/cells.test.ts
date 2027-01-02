import { emptyLeadView } from '@swift-wing/shared';
import { and, eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  changeRunStatus,
  editCell,
  listAttempts,
  listEnrichedCells,
  listLeads,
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

async function end({ workspaceId, runId }: StartedRun) {
  const change = { workspaceId, runId };
  await changeRunStatus(database, { ...change, revision: 1, from: 'running', to: 'ending' });
  return changeRunStatus(database, { ...change, revision: 2, from: 'ending', to: 'ended' });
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

async function readOtherCells(run: StartedRun) {
  const cells = await listRunCells(database, run);
  return cells.filter(({ rowId }) => rowId !== rowIdAt(run, 0));
}

async function readClock() {
  const [clock] = await database
    .select({ now: sql`clock_timestamp()`.mapWith(sheetRows.updatedAt) })
    .from(sheetRows)
    .limit(1);
  return clock?.now.getTime() ?? Number.NaN;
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
  const otherCells = await readOtherCells(run);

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
  expect(otherCells.map(({ status }) => status)).toEqual(Array(4).fill('queued'));
  expect(await readOtherCells(run)).toEqual(otherCells);

  expect(await save(run)).toBe('saved');
  expect(await readRow(run)).toEqual(after);
});

test('keeps the old value when a later run finds nothing', async () => {
  const first = await startRunningRun(database);
  await save(first);
  await finish(first);
  let updatedAt = (await readRow(first)).enriched?.updatedAt.getTime() ?? Number.NaN;

  for (const status of ['not_found', 'not_found', 'error'] as const) {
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
    expect(enriched?.updatedAt.getTime()).toBeGreaterThan(updatedAt);
    expect(cell?.status).toBe(status);
    updatedAt = enriched?.updatedAt.getTime() ?? Number.NaN;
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

  const list = { workspaceId, sheetId, view: emptyLeadView, offset: 0, limit: 20 };
  const page = await listLeads(database, list);
  expect(page?.leads.map(({ values }) => values['1'])).toEqual(rowIds.map(() => 'typed'));
});

test('a result that waited for an edit keeps the edit', async () => {
  const run = await startRunningRun(database);

  const pending = await whileRowIsLocked(run, async () => {
    const edited = edit(run, 'typed');
    await waitForLockWaits(database, 1);
    const saved = save(run);
    await waitForLockWaits(database, 2);
    return { results: Promise.all([edited, saved]), releasedAt: await readClock() };
  });

  expect(await pending.results).toEqual([{ status: 'saved', isDateDeleted: false }, 'kept_edit']);
  const { row, enriched, cell } = await readRow(run);
  expect(row?.values['1']).toBe('typed');
  expect(enriched).toMatchObject({ status: null, valueEndpointId: null });
  for (const time of [enriched?.editedAt, enriched?.updatedAt, row?.updatedAt, cell?.changedAt]) {
    expect(time?.getTime()).toBeGreaterThanOrEqual(pending.releasedAt);
  }
});

test('a result that waited has the time it was written', async () => {
  const run = await startRunningRun(database);

  const pending = await whileRowIsLocked(run, async () => {
    const saved = save(run);
    await waitForLockWaits(database, 1);
    return { saved, releasedAt: await readClock() };
  });

  expect(await pending.saved).toBe('saved');
  const { row, enriched, cell } = await readRow(run);
  for (const time of [enriched?.updatedAt, row?.updatedAt, cell?.changedAt]) {
    expect(time?.getTime()).toBeGreaterThanOrEqual(pending.releasedAt);
  }
});

test('keeps a cell the user cleared during the run', async () => {
  const run = await startRunningRun(database);

  expect(await edit(run, null)).toMatchObject({ status: 'saved' });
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
  const before = await readRow(run);

  expect(await edit(run, 'typed')).toMatchObject({ status: 'saved' });

  const { row, enriched } = await readRow(run);
  expect(row?.values['1']).toBe('typed');
  expect(enriched).toMatchObject({
    status: 'found',
    runId: run.runId,
    valueRunId: null,
    valueEndpointId: null,
  });
  expect(enriched?.editedAt).toBeInstanceOf(Date);
  expect(enriched?.updatedAt.getTime()).toBeGreaterThan(
    before.enriched?.updatedAt.getTime() ?? Number.NaN,
  );
});

test('editing an ordinary column creates no enriched cell', async () => {
  const fixture = await createSheetFixture(database);

  expect(await edit(fixture, 'typed.com', fixture.domainColumnId)).toMatchObject({
    status: 'saved',
  });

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

  expect(await edit(fixture, 'typed')).toEqual({ status: 'not_found' });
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

  expect(await pending.edited).toEqual({ status: 'not_found' });
  expect(await readSheet(fixture)).toEqual(before);
});

test.each([
  ['full', 'finished', finish],
  ['full', 'ended', end],
  ['test', 'finished', finish],
  ['test', 'ended', end],
] as const)('a %s run that has %s cannot write', async (kind, _, close) => {
  const run = await startAnother(await createSheetFixture(database), kind);
  await save(run);
  expect(await close(run)).toBe(true);
  const before = await readRow(run);
  const otherCells = await readOtherCells(run);

  expect(await save(run, { ...found, value: 'late@example.com' })).toBe('not_held');
  expect(await save(run, { status: 'error' })).toBe('not_held');
  expect(await save(run, found, 1)).toBe('not_held');
  expect(await readRow(run)).toEqual(before);
  expect(await readOtherCells(run)).toEqual(otherCells);
});

test('a running full run cannot write to a cell it no longer holds', async () => {
  const run = await startRunningRun(database);
  await database
    .update(runCells)
    .set({ heldColumnId: null })
    .where(and(eq(runCells.runId, run.runId), eq(runCells.rowId, rowIdAt(run, 0))));
  const before = await readRow(run);

  expect(await save(run)).toBe('not_held');

  expect(before).toMatchObject({ cell: { status: 'queued', heldColumnId: null } });
  expect(await readRow(run)).toEqual(before);
});

test('a later run over the same rows leaves the earlier run as it was', async () => {
  const first = await startRunningRun(database);
  const { workspaceId } = first;
  const cell = { workspaceId, runId: first.runId, rowId: rowIdAt(first, 0) };
  const step = { ...cell, pass: 1, position: 1 };
  const readFirstRun = () =>
    Promise.all([listRunCells(database, first), listAttempts(database, cell)]);
  await first.settle(0, await first.send(0));
  await saveAttemptOutcome(database, { ...step, outcome: 'accepted' });
  await save(first);
  await finish(first);
  const before = await readFirstRun();
  const later = await startAnother(first);
  const { runId } = later;

  expect(await first.reserve(0, { runId })).toMatchObject({ kind: 'send' });
  expect(await saveAttemptOutcome(database, { ...step, runId, outcome: 'rejected' })).toBe(true);
  expect(await save(later, { status: 'error' })).toBe('saved');

  expect(before[1]).toMatchObject([{ attempt: { outcome: 'accepted' } }]);
  expect(await readFirstRun()).toEqual(before);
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

test('ignores another workspace', async () => {
  const run = await startRunningRun(database);
  await run.send(0);
  const { workspaceId, emailColumnId } = await createSheetFixture(database);
  const stranger = { ...run, workspaceId };
  const attempt = { workspaceId, runId: run.runId, rowId: rowIdAt(run, 0), pass: 1 };
  const before = await readRow(run);

  expect(await edit(stranger, 'typed')).toEqual({ status: 'not_found' });
  expect(await edit(run, 'typed', emailColumnId)).toEqual({ status: 'not_found' });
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
