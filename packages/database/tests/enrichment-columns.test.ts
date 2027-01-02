import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  deleteColumn,
  endSheetRuns,
  ensureEnrichmentColumn,
  findRun,
  findWaterfall,
  listEnrichedCells,
  listLiveColumns,
  renameColumn,
  saveCellResult,
  saveWaterfallVersion,
} from '../src/index.ts';
import { sheetColumns, sheetRows } from '../src/schema/index.ts';
import {
  createEnrichedList,
  createWorkspace,
  makeLive,
  openRun,
  rowAt,
  setLeadLimit,
} from './enriched-list.ts';
import { importTestFile, nameAndCompany, toRows } from './import-file.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const unknownId = '019c0000-0000-7000-8000-000000000000';

function chooseInputs(list: { nameColumnId: string; companyColumnId: string }) {
  return [
    { name: 'name', columnId: list.nameColumnId },
    { name: 'company', columnId: list.companyColumnId },
  ] as const;
}

async function readVersion(list: Awaited<ReturnType<typeof createEnrichedList>>) {
  const saved = await saveWaterfallVersion(database, {
    ...list.reference,
    columnId: list.columnId,
  });
  const waterfall = await findWaterfall(database, {
    workspaceId: list.workspaceId,
    versionId: saved?.versionId ?? unknownId,
  });
  if (waterfall === undefined) {
    throw new Error('The waterfall was not saved');
  }
  return waterfall;
}

test('adds one column per output, also when two people add it at once', async () => {
  const list = await createEnrichedList(database);
  const request = {
    ...list.reference,
    output: 'phone_number',
    inputs: chooseInputs(list),
  } as const;

  const results = await Promise.all(
    Array.from({ length: 5 }, () => ensureEnrichmentColumn(database, request)),
  );

  expect(results.map(({ status }) => status).sort()).toEqual([
    'added',
    'exists',
    'exists',
    'exists',
    'exists',
  ]);
  const columns = await listLiveColumns(database, list.sheetId);
  expect(columns.map(({ key, kind, name }) => ({ key, kind, name }))).toEqual([
    { key: 1, kind: 'text', name: 'Name' },
    { key: 2, kind: 'text', name: 'Company' },
    { key: 3, kind: 'waterfall', name: 'Work email' },
    { key: 4, kind: 'waterfall', name: 'Phone' },
  ]);
});

test('takes over an imported column and marks its values as typed in', async () => {
  const workspaceId = await createWorkspace(database);
  const { listId: sheetId } = await importTestFile(database, {
    workspaceId,
    fileColumns: ['Name', 'Company', 'Role'],
    targets: [...nameAndCompany, { kind: 'new', name: 'Role' }],
    rows: toRows([
      ['Ada', 'Analytical', 'Owner'],
      ['Grace', 'Navy', '  '],
      ['Alan', 'Bletchley', ''],
    ]),
  });
  const [name, company, role] = await listLiveColumns(database, sheetId);
  if (name === undefined || company === undefined || role === undefined) {
    throw new Error('The columns were not imported');
  }
  await database
    .update(sheetColumns)
    .set({ field: 'job_title' })
    .where(eq(sheetColumns.id, role.id));

  const added = await ensureEnrichmentColumn(database, {
    workspaceId,
    sheetId,
    output: 'job_title',
    inputs: chooseInputs({ nameColumnId: name.id, companyColumnId: company.id }),
  });

  expect(added).toEqual({ status: 'added', columnId: role.id });
  const lead = await listLeadIds(sheetId);
  const cells = await listEnrichedCells(database, { workspaceId, sheetId, rowIds: lead });
  expect(cells).toHaveLength(1);
  expect(cells[0]).toMatchObject({ rowId: lead[0], status: 'found', runId: null });
  expect(cells[0]?.editedAt).toBeInstanceOf(Date);
});

async function listLeadIds(sheetId: string) {
  const rows = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId))
    .orderBy(sheetRows.position);
  return rows.map(({ id }) => id);
}

test('refuses live lists, foreign lists and columns that are not in the list', async () => {
  const list = await createEnrichedList(database);
  const other = await createEnrichedList(database);
  const request = {
    ...list.reference,
    output: 'phone_number',
    inputs: chooseInputs(list),
  } as const;

  expect(
    await ensureEnrichmentColumn(database, { ...request, workspaceId: other.workspaceId }),
  ).toEqual({ status: 'not_found' });
  expect(
    await ensureEnrichmentColumn(database, { ...request, inputs: chooseInputs(other) }),
  ).toEqual({ status: 'input_not_found' });
  await makeLive(database, list.sheetId);
  expect(await ensureEnrichmentColumn(database, request)).toEqual({ status: 'live_list' });
});

test('saves a new version only when something changed', async () => {
  const list = await createEnrichedList(database);
  const first = await readVersion(list);

  expect((await readVersion(list)).version.id).toBe(first.version.id);
  expect(first.version).toMatchObject({ number: 1, rowLimitMicros: 100_000 });

  await setLeadLimit(database, list.workspaceId, 12_000);
  const second = await readVersion(list);
  expect(second.version).toMatchObject({ number: 2, rowLimitMicros: 12_000 });

  const domainColumnId = await list.addColumn('company_domain');
  const third = await readVersion(list);
  expect(third.version.number).toBe(3);
  expect(third.inputs.map(({ columnId, name }) => ({ name, columnId }))).toContainEqual({
    name: 'domain',
    columnId: domainColumnId,
  });
});

test('never lets a column read itself through another one', async () => {
  const list = await createEnrichedList(database, { output: 'company_domain' });
  await list.addColumn('work_email');

  const { inputs } = await readVersion(list);

  expect(inputs.map(({ name }) => name)).toEqual(['company']);
});

test('renames a column unless another one has the name', async () => {
  const list = await createEnrichedList(database);
  const other = await createWorkspace(database);
  const column = { ...list.reference, columnId: list.columnId };

  expect(await renameColumn(database, { ...column, name: ' company ' })).toBe('name_taken');
  expect(await renameColumn(database, { ...column, name: 'work EMAIL' })).toBe('renamed');
  expect(await renameColumn(database, { ...column, workspaceId: other, name: 'Mine' })).toBe(
    'not_found',
  );
  const columns = await listLiveColumns(database, list.sheetId);
  expect(columns.at(-1)?.name).toBe('work EMAIL');
});

test('keeps a column that another one reads', async () => {
  const list = await createEnrichedList(database);

  expect(
    await deleteColumn(database, { ...list.reference, columnId: list.companyColumnId }),
  ).toEqual({ status: 'in_use', columnName: 'Company', readerName: 'Work email' });
});

test('ends the run of a deleted column and writes no more results', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await openRun(database, run);
  const other = await createWorkspace(database);
  const column = { ...list.reference, columnId: list.columnId };

  expect(await deleteColumn(database, { ...column, workspaceId: other })).toEqual({
    status: 'not_found',
  });
  expect(await deleteColumn(database, column)).toEqual({
    status: 'deleted',
    endedRunIds: [run.runId],
    deletedDateCount: 0,
  });
  expect((await findRun(database, run))?.run.status).toBe('ending');
  expect(
    await saveCellResult(database, {
      ...run,
      rowId: rowAt(list, 0),
      result: { status: 'not_found' },
    }),
  ).toBe('not_held');
  expect(await listLiveColumns(database, list.sheetId)).toHaveLength(2);
});

test('ends every run of a list once', async () => {
  const list = await createEnrichedList(database);
  const phoneColumnId = await list.addColumn('phone_number');
  const [email, phone] = [await list.startRun(), await list.startRun({ columnId: phoneColumnId })];
  const other = await createWorkspace(database);

  expect(await endSheetRuns(database, { ...list.reference, workspaceId: other })).toEqual([]);
  expect((await endSheetRuns(database, list.reference)).sort()).toEqual(
    [email.runId, phone.runId].sort(),
  );
  expect(await endSheetRuns(database, list.reference)).toEqual([]);
});
