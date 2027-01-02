import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  findImportResult,
  importLeads,
  indexLeadChanges,
  listColumns,
  requestChangedLists,
} from '../src/index.ts';
import { createLeadList as createListOfLeads } from '../src/queries/live-lists.ts';
import { audienceTargets, leads, sheetRows, sheetStats } from '../src/schema/index.ts';
import { createLinkedAudience } from './audience-fixture.ts';
import { describeImport, importTestFile, toField, toRows } from './import-file.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const minute = 60_000;
const fields = ['name', 'company', 'agreed_to_ads_on', 'ads_agreement'] as const;
const targets = fields.map(toField);
const how = 'Tick box in our plugin, https://shop.example/terms';
const older = 'Fair in Riyadh';
const ada = { name: 'Ada', company: 'Acme' };
const bob = { name: 'Bob', company: 'Birch' };

async function openList(
  people: readonly TestLead[],
  columns: readonly (keyof TestLead)[] = fields,
) {
  const workspaceId = await createWorkspace(database);
  return createLeadList(database, { workspaceId, fields: columns, leads: people });
}

type OpenList = Awaited<ReturnType<typeof openList>>;

async function importInto(
  { workspaceId, sheetId }: Pick<OpenList, 'sheetId' | 'workspaceId'>,
  lines: readonly (readonly string[])[],
  unread: readonly number[] = [],
) {
  const { importId } = await importTestFile(database, {
    workspaceId,
    targets,
    destination: { listId: sheetId },
    rows: toRows(lines).map((row, index) => ({ ...row, isDateUnread: unread.includes(index) })),
  });
  return findImportResult(database, { workspaceId, importId, shownRejections: 100 });
}

async function indexAll() {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}

function setDeletedDate({ sheetId }: OpenList, deletedAgreementOn: string) {
  return database
    .update(sheetRows)
    .set({ deletedAgreementOn })
    .where(eq(sheetRows.sheetId, sheetId));
}

test('counts who came in with a date, and the dates that could not be read', async () => {
  const workspaceId = await createWorkspace(database);

  const { importId, listId } = await importTestFile(database, {
    workspaceId,
    targets,
    rows: toRows([
      ['Ada', 'Acme', '2026-04-03', how],
      ['Bob', 'Birch', '', ''],
      ['Cleo', 'Cedar', '', how],
      ['Ada', 'Acme', '', how],
    ]).map((row, index) => ({ ...row, isDateUnread: index >= 2 })),
  });

  expect(
    await findImportResult(database, { workspaceId, importId, shownRejections: 10 }),
  ).toMatchObject({
    ...{ importedCount: 3, rejectedCount: 1 },
    ...{ datedCount: 1, unreadDateCount: 1, updatedCount: 0 },
  });
  expect(await listRowsByField(database, listId)).toEqual([
    { ...ada, agreed_to_ads_on: '2026-04-03', ads_agreement: how },
    bob,
    { name: 'Cleo', company: 'Cedar', ads_agreement: how },
  ]);
});

test('a lead in the list gets a date and its answer, and keeps its other values', async () => {
  const list = await openList([{ ...ada, company: 'ACME GmbH' }, bob], ['name', 'company']);

  const result = await importInto(list, [
    ['ada', 'acme', '2026-04-03', how],
    ['Cleo', 'Cedar', '2026-04-04', how],
    ['Bob', 'Birch', '', ''],
  ]);

  expect(result).toMatchObject({
    ...{ importedCount: 1, rejectedCount: 2 },
    ...{ datedCount: 1, unreadDateCount: 0, updatedCount: 1 },
    rejections: [
      { lineNumber: 2, reason: 'Already in this list, date added' },
      { lineNumber: 4, reason: 'Already in this list' },
    ],
  });
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { name: 'Ada', company: 'ACME GmbH', agreed_to_ads_on: '2026-04-03', ads_agreement: how },
    bob,
    { name: 'Cleo', company: 'Cedar', agreed_to_ads_on: '2026-04-04', ads_agreement: how },
  ]);
});

test.each<[string, TestLead, readonly [string, string], TestLead]>([
  [
    'an older date',
    { agreed_to_ads_on: '2026-04-02', ads_agreement: older },
    ['2026-04-03', how],
    { agreed_to_ads_on: '2026-04-03', ads_agreement: how },
  ],
  [
    'the same date',
    { agreed_to_ads_on: '2026-04-03', ads_agreement: older },
    ['2026-04-03', how],
    { agreed_to_ads_on: '2026-04-03', ads_agreement: older },
  ],
  [
    'a later date',
    { agreed_to_ads_on: '4 April 2026', ads_agreement: older },
    ['2026-04-03', how],
    { agreed_to_ads_on: '4 April 2026', ads_agreement: older },
  ],
  [
    'words that are no date',
    { agreed_to_ads_on: 'yes', ads_agreement: older },
    ['2026-04-03', how],
    { agreed_to_ads_on: '2026-04-03', ads_agreement: how },
  ],
  ['no date, and the file has no answer', {}, ['2026-04-03', ''], {}],
  ['no date, and the file says only yes', {}, ['2026-04-03', 'Yes'], {}],
  ['no date, and the file has none', { ads_agreement: older }, ['', how], { ads_agreement: older }],
])('a lead in the list with %s', async (_, before, line, after) => {
  const list = await openList([{ ...ada, ...before }]);

  const result = await importInto(list, [['Ada', 'Acme', ...line]]);

  expect(await listRowsByField(database, list.sheetId)).toEqual([{ ...ada, ...after }]);
  const isUpdated = JSON.stringify(before) !== JSON.stringify(after);
  expect(result).toMatchObject({
    ...{ importedCount: 0, datedCount: 0, updatedCount: isUpdated ? 1 : 0 },
  });
});

test('a date that somebody deleted comes back only with a later one', async () => {
  const list = await openList([ada]);
  await setDeletedDate(list, '2026-04-03');
  const send = async (day: string) =>
    (await importInto(list, [['Ada', 'Acme', day, how]]))?.updatedCount;

  expect(await send('2026-04-02')).toBe(0);
  expect(await send('2026-04-03')).toBe(0);
  expect(await listRowsByField(database, list.sheetId)).toEqual([ada]);
  expect(await send('2026-04-04')).toBe(1);
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { ...ada, agreed_to_ads_on: '2026-04-04', ads_agreement: how },
  ]);
});

test('the latest line of a person counts, and the person once', async () => {
  const list = await openList([ada]);

  const result = await importInto(
    list,
    [
      ['Ada', 'Acme', '2026-04-03', older],
      ['Ada', 'Acme', '2026-05-06', how],
      ['Ada', 'Acme', '2026-04-04', older],
      ['Ada', 'Acme', '', older],
    ],
    [3],
  );

  expect(result).toMatchObject({ updatedCount: 1, unreadDateCount: 1, rejectedCount: 4 });
  expect(
    result?.rejections.flatMap(({ lineNumber, reason }) =>
      reason === 'Already in this list' ? [] : [lineNumber],
    ),
  ).toEqual([3]);
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { ...ada, agreed_to_ads_on: '2026-05-06', ads_agreement: how },
  ]);
});

test('what somebody types or deletes during the import stays', async () => {
  const before = { agreed_to_ads_on: '2026-04-02', ads_agreement: older };
  const list = await openList([{ ...ada, ...before }, bob]);
  const [adaRow = '', bobRow = ''] = list.rowIds;
  const held = Promise.withResolvers<true>();
  const finished = Promise.withResolvers<true>();
  const typing = database.transaction(async (transaction) => {
    await transaction
      .update(sheetRows)
      .set({ values: { 1: 'Ada', 2: 'Acme', 3: '2026-05-06', 4: older } })
      .where(eq(sheetRows.id, adaRow));
    await transaction
      .update(sheetRows)
      .set({ deletedAgreementOn: '2026-05-06' })
      .where(eq(sheetRows.id, bobRow));
    held.resolve(true);
    await finished.promise;
  });
  await held.promise;
  const importing = importInto(list, [
    ['Ada', 'Acme', '2026-04-03', how],
    ['Bob', 'Birch', '2026-04-03', how],
  ]);
  await waitForLockWaits(database, 1);
  finished.resolve(true);
  await typing;

  expect((await importing)?.updatedCount).toBe(0);
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { ...ada, ...before, agreed_to_ads_on: '2026-05-06' },
    bob,
  ]);
});

test('the date reaches the index, a saved search and the audience', async () => {
  const { workspaceId, sheetId, targetId } = await createLinkedAudience(database);
  const people = [['Ada', 'Acme', '', '']];
  await importInto({ workspaceId, sheetId }, people);
  await indexAll();
  const saved = await createListOfLeads(database, {
    ...{ workspaceId, requestId: crypto.randomUUID(), name: 'Everybody', isLive: true },
    rules: {
      ...{ kind: 'group', id: 'all', match: 'all' },
      rules: [{ kind: 'rule', id: 'name', field: 'name', operator: 'is_not_empty', values: [] }],
    },
  });
  const later = new Date(Date.now() + 20 * minute);
  await database
    .update(audienceTargets)
    .set({ listReadAt: new Date(), syncedRevision: 1, requestedRevision: 1 })
    .where(eq(audienceTargets.id, targetId));
  await database
    .update(sheetStats)
    .set({ changedAt: new Date(Date.now() - 60 * minute) })
    .where(eq(sheetStats.sheetId, sheetId));
  await requestChangedLists(database, later);
  const readRevision = async () =>
    (
      await database
        .select({ revision: audienceTargets.requestedRevision })
        .from(audienceTargets)
        .where(eq(audienceTargets.id, targetId))
    )[0]?.revision;
  expect(await readRevision()).toBe(1);

  await importInto({ workspaceId, sheetId }, [['Ada', 'Acme', '2026-04-03', how]]);
  await indexAll();
  await requestChangedLists(database, later);

  const agreement = { agreed_to_ads_on: '2026-04-03', ads_agreement: how };
  expect(
    await database
      .select({ agreed_to_ads_on: leads.agreedToAdsOn, ads_agreement: leads.adsAgreement })
      .from(leads)
      .where(eq(leads.sheetId, sheetId)),
  ).toEqual([agreement]);
  expect(
    await listRowsByField(database, saved.status === 'created' ? saved.listId : ''),
  ).toMatchObject([agreement]);
  expect(await readRevision()).toBe(2);
});

test('50,000 leads that are in the list get a date within 30 seconds', async () => {
  const workspaceId = await createWorkspace(database);
  const people = Array.from({ length: 50_000 }, (_, index) => [`Lead ${String(index)}`, 'Acme']);
  const { listId } = await importTestFile(database, { workspaceId, rows: toRows(people) });
  const request = describeImport({
    workspaceId,
    targets,
    destination: { listId },
    rows: toRows(people.map((cells) => [...cells, '2026-04-03', how])),
  });
  const started = Date.now();

  const result = await importLeads(database, request);

  expect(Date.now() - started).toBeLessThan(30_000);
  const importId = result.status === 'imported' ? result.importId : '';
  expect(
    await findImportResult(database, { workspaceId, importId, shownRejections: 0 }),
  ).toMatchObject({ importedCount: 0, rejectedCount: 50_000, updatedCount: 50_000 });
  const key = (await listColumns(database, listId)).find(
    ({ field }) => field === 'agreed_to_ads_on',
  )?.key;
  const dated = await database
    .select({ values: sheetRows.values })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, listId));
  expect(dated.every(({ values }) => values[String(key)] === '2026-04-03')).toBe(true);
});
