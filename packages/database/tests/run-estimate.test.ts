import type { LeadSelection, RunGroups } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  changeRunStatus,
  deleteLeads,
  editCell,
  estimateRun,
  findRun,
  listRunCells,
  listRunnableRows,
  countLeftOutSources,
  mostForOneLead,
  startColumnRun,
} from '../src/index.ts';
import {
  createEnrichedList,
  createLeads,
  createWorkspace,
  finishRow,
  makeLive,
  noGroups,
  openRun,
  rowAt,
  setLeadLimit,
} from './enriched-list.ts';
import type { EnrichedList } from './enriched-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

async function createMixedList() {
  const list = await createEnrichedList(database, { leads: createLeads(12) });
  const rowIds = Array.from({ length: 6 }, (_, index) => rowAt(list, index));
  const run = await list.startRun({ selection: { kind: 'rows', rowIds } });
  await openRun(database, run);
  const results = ['found', 'found', 'not_found', 'error', 'error', 'error'] as const;
  for (const [index, result] of results.entries()) {
    await finishRow(database, { ...run, rowId: rowAt(list, index) }, result);
  }
  await finish(run);
  await editCell(database, {
    workspaceId: list.workspaceId,
    rowId: rowAt(list, 6),
    columnId: list.columnId,
    value: 'typed@example.com',
  });
  await editCell(database, {
    workspaceId: list.workspaceId,
    rowId: rowAt(list, 5),
    columnId: list.columnId,
    value: 'typed@example.com',
  });
  await list.startRun({ selection: { kind: 'rows', rowIds: [rowAt(list, 7)] } });
  await deleteLeads(database, {
    ...list.reference,
    selection: { kind: 'rows', rowIds: [rowAt(list, 11)] },
  });
  return list;
}

async function finish(run: { workspaceId: string; runId: string }) {
  await changeRunStatus(database, { ...run, revision: 1, from: 'running', to: 'finished' });
}

const selections: { name: string; of: (list: EnrichedList) => LeadSelection }[] = [
  { name: 'all', of: () => ({ kind: 'all' }) },
  { name: 'failed', of: () => ({ kind: 'failed' }) },
  { name: 'rows', of: (list) => ({ kind: 'rows', rowIds: list.rowIds.slice(1, 9) }) },
  {
    name: 'view',
    of: (list) => ({
      kind: 'view',
      view: { search: 'lead 1', filters: [], sort: null },
      exceptRowIds: [rowAt(list, 9)],
    }),
  },
];

const everyGroup: RunGroups[] = [false, true].flatMap((failed) =>
  [false, true].flatMap((notFound) =>
    [false, true].flatMap((found) =>
      [false, true].map((typed) => ({ failed, notFound, found, typed })),
    ),
  ),
);

test.each(selections)('estimates exactly the leads that run: $name', async ({ of }) => {
  const list = await createMixedList();
  const scope = { ...list.reference, columnId: list.columnId, selection: of(list) };

  for (const include of everyGroup) {
    const estimate = await estimateRun(database, { ...scope, include });
    const rowIds = await listRunnableRows(database, { ...scope, include });
    expect(rowIds).toHaveLength(estimate.runCount);
    expect(new Set(rowIds).size).toBe(rowIds.length);
    expect(list.rowIds.filter((id) => rowIds.includes(id))).toEqual(rowIds);
  }
});

test('counts every group and starts exactly that many cells', async () => {
  const list = await createMixedList();
  const include = { ...noGroups, failed: true, typed: true };

  const estimate = await estimateRun(database, {
    ...list.reference,
    columnId: list.columnId,
    selection: { kind: 'all' },
    include,
  });
  const run = await list.startRun({ include });

  expect(estimate).toEqual({
    scopeCount: 11,
    runCount: 7,
    heldCount: 1,
    counts: { failed: 2, notFound: 1, found: 2, typed: 2 },
  });
  expect(await listRunCells(database, run)).toHaveLength(7);
});

test('refuses leads with an answer, leads in a run and lists of others', async () => {
  const list = await createEnrichedList(database);
  const other = await createWorkspace(database);
  const run = await list.startRun();
  expect((await findRun(database, run))?.run.spendingLimitMicros).toBe(1_000_000);

  expect(await list.start()).toEqual({ status: 'no_rows' });
  expect(
    await estimateRun(database, {
      ...list.reference,
      columnId: list.nameColumnId,
      selection: { kind: 'all' },
      include: noGroups,
    }),
  ).toMatchObject({ scopeCount: 0, runCount: 0 });
  expect(
    await startColumnRun(database, {
      sheetId: list.sheetId,
      workspaceId: other,
      columnId: list.columnId,
      selection: { kind: 'all' },
      include: noGroups,
      limitMicros: 1000,
    }),
  ).toEqual({ status: 'not_found' });
});

test('starts the same leads once for two people', async () => {
  const list = await createEnrichedList(database);

  const results = await Promise.all(Array.from({ length: 5 }, () => list.start()));

  expect(results.filter(({ status }) => status === 'started')).toHaveLength(1);
  expect(results.filter(({ status }) => status === 'no_rows')).toHaveLength(4);
});

test('needs a limit for a column that costs something, and none for a free one', async () => {
  const list = await createEnrichedList(database);

  expect(await list.start({ limitMicros: null })).toEqual({ status: 'limit_required' });
  await makeLive(database, list.sheetId);
  expect(await list.start()).toEqual({ status: 'live_list' });
});

test('refuses to read a column that another run still fills', async () => {
  const list = await createEnrichedList(database, { output: 'company_domain' });
  await list.startRun();
  const emailColumnId = await list.addColumn('work_email');

  expect(await list.start({ columnId: emailColumnId })).toEqual({ status: 'input_in_use' });
});

test('caps the price of one lead at the limit for one lead', async () => {
  expect(mostForOneLead('work_email', null)).toBe(19_724);
  expect(mostForOneLead('work_email', 12_000)).toBe(12_000);
  expect(mostForOneLead('phone_number', 10_000)).toBe(5834);
  expect(countLeftOutSources('phone_number', 10_000)).toBe(1);
  expect(countLeftOutSources('phone_number', null)).toBe(0);
  expect(mostForOneLead('personal_email', 25_000)).toBe(0);
  expect(countLeftOutSources('personal_email', 25_000)).toBe(1);
  const list = await createEnrichedList(database);
  await setLeadLimit(database, list.workspaceId, null);
  expect(await list.start()).toMatchObject({ status: 'started' });
});
