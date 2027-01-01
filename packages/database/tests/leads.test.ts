import type { LeadSelection, LeadView } from '@swift-wing/shared';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  changeRunStatus,
  deleteColumn,
  deleteLeads,
  editCell,
  findLead,
  listLeads,
  listLeadsById,
  recordSend,
  streamLeads,
} from '../src/index.ts';
import { events, sheetRows } from '../src/schema/index.ts';
import {
  at,
  createEnrichedList,
  createWorkspace,
  finishRow,
  openRun,
  reserveFirst,
  rowAt,
} from './enriched-list.ts';
import type { EnrichedList } from './enriched-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const emptyView: LeadView = { search: '', filters: [], sort: null };
const people = [
  ['Ada', '50% Off'],
  ['Émile', '50 Off'],
  ['Zoe', 'a_b'],
  ['Bea', 'axb'],
  ['', String.raw`back\slash`],
] as const;

async function find(list: EnrichedList, view: Partial<LeadView>, page = { offset: 0, limit: 200 }) {
  const result = await listLeads(database, {
    ...list.reference,
    ...page,
    view: { ...emptyView, ...view },
  });
  if (result === undefined) {
    throw new Error('The list was not found');
  }
  return { ...result, numbers: result.leads.map(({ number }) => number) };
}

test.each([
  { search: '50%', numbers: [1] },
  { search: 'A_B', numbers: [3] },
  { search: String.raw`k\s`, numbers: [5] },
  { search: 'off', numbers: [1, 2] },
  { search: 'nobody', numbers: [] },
])('finds exactly the text $search', async ({ search, numbers }) => {
  const list = await createEnrichedList(database, { leads: people });

  const result = await find(list, { search });

  expect(result.numbers).toEqual(numbers);
  expect(result.matchCount).toBe(numbers.length);
});

test('keeps the number of a lead in every sort and page', async () => {
  const list = await createEnrichedList(database, { leads: people });
  const sort = { key: 1, direction: 'asc' } as const;

  expect((await find(list, { sort })).numbers).toEqual([1, 4, 2, 3, 5]);
  expect((await find(list, { sort: { key: 1, direction: 'desc' } })).numbers).toEqual([
    3, 2, 4, 1, 5,
  ]);
  expect((await find(list, { sort }, { offset: 1, limit: 2 })).numbers).toEqual([4, 2]);
  expect((await find(list, {}, { offset: 3, limit: 2 })).numbers).toEqual([4, 5]);
  expect((await find(list, { sort: { key: 99, direction: 'asc' } })).numbers).toEqual([
    1, 2, 3, 4, 5,
  ]);
});

test('never finds or returns values of a deleted column', async () => {
  const list = await createEnrichedList(database);
  await editCell(database, {
    workspaceId: list.workspaceId,
    rowId: rowAt(list, 0),
    columnId: list.columnId,
    value: 'ada@example.com',
  });
  expect((await find(list, { search: 'ada@' })).matchCount).toBe(1);

  await deleteColumn(database, { ...list.reference, columnId: list.columnId });

  expect((await find(list, { search: 'ada@' })).matchCount).toBe(0);
  const filters = [{ key: 3, operator: 'contains', value: 'ada' }] as const;
  expect((await find(list, { filters: [...filters] })).matchCount).toBe(0);
  expect((await find(list, {})).leads[0]?.values).toEqual({ '1': 'Lead 1', '2': 'Company 1' });
});

async function createMixedList() {
  const list = await createEnrichedList(database, {
    leads: Array.from({ length: 7 }, (_, index) => [`Lead ${String(index)}`, 'Same'] as const),
  });
  const rows = [0, 1, 2, 3].map((index) => rowAt(list, index));
  const run = await list.startRun({ selection: { kind: 'rows', rowIds: rows } });
  await openRun(database, run);
  await finishRow(database, { ...run, rowId: rowAt(list, 0) }, 'found');
  await finishRow(database, { ...run, rowId: rowAt(list, 1) }, 'not_found');
  await finishRow(database, { ...run, rowId: rowAt(list, 2) }, 'error');
  await reserveFirst(database, { ...run, rowId: rowAt(list, 3) });
  await editCell(database, {
    workspaceId: list.workspaceId,
    rowId: rowAt(list, 4),
    columnId: list.columnId,
    value: 'typed@example.com',
  });
  return { ...list, run };
}

test('describes the state of every cell and the credits of every lead', async () => {
  const list = await createMixedList();

  const { leads } = await find(list, {});

  expect(leads.map(({ cells, costMicros }) => ({ ...cells['3'], costMicros }))).toMatchObject([
    { status: 'found', isTyped: false, costMicros: 900 },
    { status: 'no_match', costMicros: 0 },
    { status: 'failed', reason: 'failed', costMicros: 0 },
    { status: 'looking_up', costMicros: null },
    { status: 'found', isTyped: true, costMicros: null },
    { status: 'not_run', costMicros: null },
    { status: 'not_run', costMicros: null },
  ]);
});

test('counts the tries of the lookup of the lead itself', async () => {
  const list = await createEnrichedList(database);
  const run = await list.startRun();
  await openRun(database, run);
  const lookupIds = [
    await reserveFirst(database, { ...run, rowId: rowAt(list, 0) }),
    await reserveFirst(database, { ...run, rowId: rowAt(list, 1) }),
  ];
  for (const [index, lookupId] of [...lookupIds, ...lookupIds.slice(1)].entries()) {
    await recordSend(database, {
      ...run,
      rowId: rowAt(list, Math.min(index, 1)),
      lookupId,
      at,
      tokenFingerprint: 'fingerprint',
    });
  }

  const { leads } = await find(list, {}, { offset: 0, limit: 3 });

  expect(leads.map(({ cells }) => cells['3'])).toMatchObject([
    { status: 'looking_up', tryNumber: null },
    { status: 'trying_again', tryNumber: 2 },
    { status: 'looking_up', tryNumber: null },
  ]);
});

test.each([
  { value: 'found', numbers: [1] },
  { value: 'typed', numbers: [5] },
  { value: 'no_match', numbers: [2] },
  { value: 'failed', numbers: [3] },
  { value: 'not_run', numbers: [4, 6, 7] },
])('filters by the status $value', async ({ value, numbers }) => {
  const list = await createMixedList();
  const filters = [{ key: 3, operator: 'status_is' as const, value }];

  expect((await find(list, { filters })).numbers).toEqual(numbers);
});

test('combines filters and ignores case and spaces', async () => {
  const list = await createEnrichedList(database, { leads: people });
  const filled = { key: 1, operator: 'is_not_empty', value: '' } as const;

  expect(
    (await find(list, { filters: [filled, { key: 2, operator: 'contains', value: 'OFF' }] }))
      .numbers,
  ).toEqual([1, 2]);
  expect(
    (await find(list, { filters: [{ key: 1, operator: 'equals', value: ' ada ' }] })).numbers,
  ).toEqual([1]);
  expect(
    (await find(list, { filters: [{ key: 1, operator: 'is_empty', value: '' }] })).numbers,
  ).toEqual([5]);
});

test.each<{ selection: (list: EnrichedList) => LeadSelection; left: number[] }>([
  { selection: () => ({ kind: 'all' }), left: [] },
  { selection: () => ({ kind: 'failed' }), left: [1, 2, 3, 4, 5] },
  { selection: (list) => ({ kind: 'rows', rowIds: [rowAt(list, 1)] }), left: [1, 2, 3, 4] },
  {
    selection: (list) => ({
      kind: 'view',
      view: { ...emptyView, search: 'off' },
      exceptRowIds: [rowAt(list, 0)],
    }),
    left: [1, 2, 3, 4],
  },
])('deletes exactly the selected leads', async ({ selection, left }) => {
  const list = await createEnrichedList(database, { leads: people });
  const request = { ...list.reference, selection: selection(list) };
  const other = await createWorkspace(database);

  expect(await deleteLeads(database, { ...request, workspaceId: other })).toBe(0);
  expect(await deleteLeads(database, request)).toBe(5 - left.length);
  expect(await deleteLeads(database, request)).toBe(0);

  expect((await find(list, {})).numbers).toEqual(left);
  const recorded = await database
    .select({ kind: events.kind })
    .from(events)
    .where(eq(events.sheetId, list.sheetId))
    .orderBy(events.id);
  const joined = { kind: 'lead_joined_list' };
  expect(recorded).toEqual(left.length === 5 ? [joined] : [joined, { kind: 'lead_left_list' }]);
});

test('streams every selected lead once, in list order', async () => {
  const list = await createEnrichedList(database, { leads: [] });
  await database.insert(sheetRows).select(
    database
      .select({
        id: sql`uuidv7()`.as('id'),
        sheetId: sql`${list.sheetId}::uuid`.as('sheet_id'),
        leadId: sql`uuidv7()`.as('lead_id'),
        position: sql`(series.position / 2)`.as('position'),
        values: sql`jsonb_build_object('1', 'Lead ' || series.position)`.as('values'),
        origins: sql`'{}'::jsonb`.as('origins'),
        hasFoundContacts: sql`false`.as('has_found_contacts'),
        deletedAgreementOn: sql`null::date`.as('deleted_agreement_on'),
        phoneTypedAt: sql`null::timestamptz`.as('phone_typed_at'),
        createdAt: sql`now()`.as('created_at'),
        updatedAt: sql`now()`.as('updated_at'),
        deletedAt: sql`null::timestamptz`.as('deleted_at'),
      })
      .from(sql`generate_series(1, 10001) as series(position)`),
  );
  const batches: number[] = [];
  const seen = new Set<string>();

  for await (const rows of streamLeads(database, {
    ...list.reference,
    selection: { kind: 'all' },
  })) {
    batches.push(rows.length);
    for (const { id } of rows) {
      seen.add(id);
    }
  }

  expect(batches).toEqual([5000, 5000, 1]);
  expect(seen.size).toBe(10_001);
});

test('shows what a lead was looked up with, how long it took and what it cost', async () => {
  const list = await createMixedList();
  const detail = await findLead(database, { ...list.reference, rowId: rowAt(list, 0) });

  expect(detail).toMatchObject({
    leadCount: 7,
    lead: { number: 1 },
    lookups: [
      {
        columnId: list.columnId,
        value: 'ada@example.com',
        verification: 'verified',
        source: 'Crawl4AI',
        note: null,
        lastFailed: false,
        inputs: [
          { label: 'Name', value: 'Lead 0' },
          { label: 'Company', value: 'Same' },
        ],
        costMicros: 900,
      },
    ],
  });
});

test('says that the last lookup failed while the earlier answer stays', async () => {
  const list = await createMixedList();
  const rowId = rowAt(list, 5);
  const selection: LeadSelection = { kind: 'rows', rowIds: [rowId] };
  const first = await list.startRun({ selection });
  await openRun(database, first);
  await finishRow(database, { ...first, rowId }, 'found');
  await changeRunStatus(database, { ...first, revision: 1, from: 'running', to: 'finished' });
  const second = await list.startRun({ selection, include: { found: true } });
  await openRun(database, second);
  await finishRow(database, { ...second, rowId }, 'error');

  const detail = await findLead(database, { ...list.reference, rowId });

  expect(detail?.lookups[0]).toMatchObject({ value: 'ada@example.com', lastFailed: true });
  expect(detail?.lead.cells['3']?.status).toBe('found');
});

test('hides leads from another workspace', async () => {
  const list = await createEnrichedList(database);
  const workspaceId = await createWorkspace(database);
  const foreign = { workspaceId, sheetId: list.sheetId };

  expect(
    await listLeads(database, { ...foreign, view: emptyView, offset: 0, limit: 10 }),
  ).toBeUndefined();
  expect(await listLeadsById(database, { ...foreign, rowIds: list.rowIds })).toEqual([]);
  expect(await findLead(database, { ...foreign, rowId: rowAt(list, 0) })).toBeUndefined();
  const streamed = streamLeads(database, { ...foreign, selection: { kind: 'all' } });
  expect((await streamed.next()).done).toBe(true);
});
