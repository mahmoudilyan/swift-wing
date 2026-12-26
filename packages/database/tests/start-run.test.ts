import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { findRun, listRunCells, startRun } from '../src/index.ts';
import type { StartRunInput } from '../src/index.ts';
import {
  enrichedCells,
  runCells,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallInputs,
  waterfallVersions,
} from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';

const database = await openTestDatabase();

type Fixture = Awaited<ReturnType<typeof createSheetFixture>>;

function start(fixture: Fixture, overrides: Partial<StartRunInput> = {}) {
  return startRun(database, {
    workspaceId: fixture.workspaceId,
    versionId: fixture.versionId,
    columnName: 'Work email',
    kind: 'full',
    rowIds: fixture.rowIds,
    spendingLimitMicros: null,
    ...overrides,
  });
}

async function startedRunId(fixture: Fixture, overrides: Partial<StartRunInput> = {}) {
  const result = await start(fixture, overrides);
  if (result.status !== 'started') {
    throw new Error(`The run did not start: ${result.status}`);
  }
  return result.runId;
}

function cellsOf({ workspaceId }: Fixture, runId: string) {
  return listRunCells(database, { workspaceId, runId });
}

function runsOf({ sheetId }: Fixture) {
  return database.$count(runs, eq(runs.sheetId, sheetId));
}

function deleteRow(rowId: string | undefined) {
  return database
    .update(sheetRows)
    .set({ deletedAt: new Date() })
    .where(eq(sheetRows.id, rowId ?? ''));
}

async function addDomainWaterfall({ sheetId, versionId, domainColumnId }: Fixture) {
  const [column] = await database
    .insert(sheetColumns)
    .values({ sheetId, key: 3, kind: 'waterfall', name: 'Company domain', position: 3 })
    .returning({ id: sheetColumns.id });
  if (column === undefined) {
    throw new Error('The column was not created');
  }
  const [version] = await database
    .insert(waterfallVersions)
    .values({ sheetId, columnId: column.id, number: 1, output: 'company_domain' })
    .returning({ id: waterfallVersions.id });
  if (version === undefined) {
    throw new Error('The waterfall was not created');
  }
  await database
    .insert(waterfallInputs)
    .values({ sheetId, versionId: version.id, name: 'website', columnId: domainColumnId });
  await database
    .insert(waterfallInputs)
    .values({ sheetId, versionId, name: 'company_domain', columnId: column.id });
  return { columnName: 'Company domain', versionId: version.id };
}

async function addPhoneWaterfall({ sheetId, emailColumnId }: Fixture) {
  const [column] = await database
    .insert(sheetColumns)
    .values({ sheetId, key: 3, kind: 'waterfall', name: 'Phone', position: 3 })
    .returning({ id: sheetColumns.id });
  if (column === undefined) {
    throw new Error('The column was not created');
  }
  const [version] = await database
    .insert(waterfallVersions)
    .values({
      sheetId,
      columnId: column.id,
      number: 1,
      output: 'phone_number',
      conditionColumnId: emailColumnId,
      conditionOperator: 'is_empty',
    })
    .returning({ id: waterfallVersions.id });
  if (version === undefined) {
    throw new Error('The waterfall was not created');
  }
  return { columnName: 'Phone', versionId: version.id };
}

test('starts a run with one queued cell per row', async () => {
  const fixture = await createSheetFixture(database);
  const rowIds = fixture.rowIds.toReversed();
  const runId = await startedRunId(fixture, { rowIds, spendingLimitMicros: 50_000 });

  const found = await findRun(database, { workspaceId: fixture.workspaceId, runId });
  expect(found?.run).toMatchObject({
    sheetId: fixture.sheetId,
    versionId: fixture.versionId,
    columnId: fixture.emailColumnId,
    columnName: 'Work email',
    kind: 'full',
    status: 'starting',
    revision: 0,
    spendingLimitMicros: 50_000,
  });
  const cells = await cellsOf(fixture, runId);
  expect(
    cells.map(({ rowId, ordinal, status, heldColumnId, pass }) => ({
      rowId,
      ordinal,
      status,
      heldColumnId,
      pass,
    })),
  ).toEqual(
    rowIds.map((rowId, index) => ({
      rowId,
      ordinal: index + 1,
      status: 'queued',
      heldColumnId: fixture.emailColumnId,
      pass: 1,
    })),
  );
});

test('starts only one of three parallel runs on the same 5,000 cells', async () => {
  const fixture = await createSheetFixture(database, { rowCount: 5000 });

  const results = await Promise.all([start(fixture), start(fixture), start(fixture)]);

  expect(results.map((result) => result.status).sort()).toEqual([
    'cells_in_use',
    'cells_in_use',
    'started',
  ]);
  expect(await runsOf(fixture)).toBe(1);
  expect(
    await database.$count(
      runCells,
      and(eq(runCells.sheetId, fixture.sheetId), isNotNull(runCells.heldColumnId)),
    ),
  ).toBe(5000);
});

test('leaves out deleted rows and rows from another sheet', async () => {
  const fixture = await createSheetFixture(database);
  const other = await createSheetFixture(database);
  await deleteRow(fixture.rowIds[1]);

  const runId = await startedRunId(fixture, {
    rowIds: [...fixture.rowIds, ...other.rowIds.slice(0, 1)],
  });

  const cells = await cellsOf(fixture, runId);
  expect(cells.map((cell) => cell.rowId)).toEqual(
    fixture.rowIds.filter((rowId) => rowId !== fixture.rowIds[1]),
  );
});

test('does not start with no rows left', async () => {
  const fixture = await createSheetFixture(database);
  await deleteRow(fixture.rowIds[0]);

  expect(await start(fixture, { rowIds: fixture.rowIds.slice(0, 1) })).toEqual({
    status: 'no_rows',
  });
  expect(await start(fixture, { rowIds: [] })).toEqual({ status: 'no_rows' });
  expect(await runsOf(fixture)).toBe(0);
});

test('does not start on a column that another run reads or fills at the same time', async () => {
  for (let repeat = 0; repeat < 10; repeat += 1) {
    const fixture = await createSheetFixture(database);
    const domain = await addDomainWaterfall(fixture);

    const results = await Promise.all([start(fixture), start(fixture, domain)]);

    expect(results.map((result) => result.status).sort()).toEqual(['input_in_use', 'started']);
  }
});

test('does not fill a column that an unfinished run reads, or read one that it fills', async () => {
  const reading = await createSheetFixture(database);
  const readingDomain = await addDomainWaterfall(reading);
  await startedRunId(reading);
  const filling = await createSheetFixture(database);
  const fillingDomain = await addDomainWaterfall(filling);
  await startedRunId(filling, fillingDomain);

  expect(await start(reading, readingDomain)).toEqual({ status: 'input_in_use' });
  expect(await start(filling)).toEqual({ status: 'input_in_use' });
  expect(await start(filling, { kind: 'test' })).toEqual({ status: 'input_in_use' });
  expect(await start(reading, { ...readingDomain, kind: 'test' })).toMatchObject({
    status: 'started',
  });
});

test('does not read a condition column that an unfinished run fills', async () => {
  const fixture = await createSheetFixture(database);
  const phone = await addPhoneWaterfall(fixture);
  await startedRunId(fixture);

  expect(await start(fixture, phone)).toEqual({ status: 'input_in_use' });
  expect(await start(fixture, { ...phone, kind: 'test' })).toEqual({ status: 'input_in_use' });
});

test('does not fill a column that the condition of an unfinished run reads', async () => {
  const fixture = await createSheetFixture(database);
  const phone = await addPhoneWaterfall(fixture);
  await startedRunId(fixture, phone);

  expect(await start(fixture)).toEqual({ status: 'input_in_use' });
});

test('ignores a condition on the column that the run fills', async () => {
  const fixture = await createSheetFixture(database);
  await database
    .update(waterfallVersions)
    .set({ conditionColumnId: fixture.emailColumnId, conditionOperator: 'is_empty' })
    .where(eq(waterfallVersions.id, fixture.versionId));
  await startedRunId(fixture, { rowIds: fixture.rowIds.slice(0, 2) });

  expect(await start(fixture, { rowIds: fixture.rowIds.slice(2) })).toMatchObject({
    status: 'started',
  });
});

test.each(['finished', 'ended'] as const)('a %s run blocks no column', async (status) => {
  const fixture = await createSheetFixture(database);
  const domain = await addDomainWaterfall(fixture);
  const runId = await startedRunId(fixture, domain);
  await database.update(runs).set({ status }).where(eq(runs.id, runId));

  expect(await start(fixture)).toMatchObject({ status: 'started' });
});

test('a paused test run blocks nobody', async () => {
  const fixture = await createSheetFixture(database);
  const domain = await addDomainWaterfall(fixture);
  const runId = await startedRunId(fixture, { ...domain, kind: 'test' });
  await database
    .update(runs)
    .set({ status: 'paused', pauseReason: 'spending_limit' })
    .where(eq(runs.id, runId));

  expect(await start(fixture)).toMatchObject({ status: 'started' });
});

test('a test run holds no cells', async () => {
  const fixture = await createSheetFixture(database);
  const overrides = { kind: 'test', columnName: 'Draft email' } as const;

  const first = await startedRunId(fixture, overrides);
  const second = await startedRunId(fixture, overrides);

  for (const runId of [first, second]) {
    const cells = await cellsOf(fixture, runId);
    expect(cells.map((cell) => cell.heldColumnId)).toEqual(fixture.rowIds.map(() => null));
    const found = await findRun(database, { workspaceId: fixture.workspaceId, runId });
    expect(found?.run).toMatchObject({ kind: 'test', columnName: 'Draft email' });
  }
});

test('refuses a waterfall it cannot run', async () => {
  const fixture = await createSheetFixture(database);
  const other = await createSheetFixture(database);
  const [unsaved] = await database
    .insert(waterfallVersions)
    .values({ sheetId: fixture.sheetId, output: 'work_email' })
    .returning({ id: waterfallVersions.id });
  const deletedColumn = await createSheetFixture(database);
  await database
    .update(sheetColumns)
    .set({ deletedAt: new Date() })
    .where(eq(sheetColumns.id, deletedColumn.emailColumnId));
  const deletedSheet = await createSheetFixture(database);
  await database
    .update(sheets)
    .set({ deletedAt: new Date() })
    .where(eq(sheets.id, deletedSheet.sheetId));
  const notFound = { status: 'not_found' };

  expect(await start(fixture, { versionId: other.versionId })).toEqual(notFound);
  expect(await start(deletedColumn)).toEqual(notFound);
  expect(await start(deletedSheet)).toEqual(notFound);
  expect(await start(fixture, { versionId: unsaved?.id ?? '' })).toEqual(notFound);
  expect(await start(fixture, { versionId: unsaved?.id ?? '', kind: 'test' })).toMatchObject({
    status: 'started',
  });
});

test('remembers when a cell was last edited', async () => {
  const fixture = await createSheetFixture(database);
  const [rowId] = fixture.rowIds;
  await database.insert(enrichedCells).values({
    sheetId: fixture.sheetId,
    rowId: rowId ?? '',
    columnId: fixture.emailColumnId,
    editedAt: sql`clock_timestamp()`,
  });

  const runId = await startedRunId(fixture);

  const copied = await database
    .select({ rowId: runCells.rowId })
    .from(runCells)
    .innerJoin(
      enrichedCells,
      and(eq(enrichedCells.rowId, runCells.rowId), eq(enrichedCells.editedAt, runCells.editedAt)),
    )
    .where(eq(runCells.runId, runId));
  expect(copied).toEqual([{ rowId }]);
  const cells = await cellsOf(fixture, runId);
  expect(cells.filter((cell) => cell.editedAt !== null)).toHaveLength(1);
});

test('throws any other refusal of the database', async () => {
  const fixture = await createSheetFixture(database);

  await expect(
    start(fixture, { rowIds: [...fixture.rowIds, ...fixture.rowIds] }),
  ).rejects.toMatchObject({ cause: { code: '23505', constraint: 'run_cells_run_id_row_id_pk' } });
  expect(await runsOf(fixture)).toBe(0);
});
