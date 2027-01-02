import type { LeadField } from '@swift-wing/shared';
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  deleteColumn,
  deleteLeads,
  editCell,
  findImportResult,
  indexLeadChanges,
  listLiveColumns,
  requestChangedLists,
} from '../src/index.ts';
import { addLeadToList } from '../src/queries/move-lead.ts';
import { audienceTargets, leads, sheetRows, sheetStats } from '../src/schema/index.ts';
import { createLinkedAudience } from './audience-fixture.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const minute = 60_000;
const fields = ['name', 'company', 'agreed_to_ads_on', 'ads_agreement'] as const;
const how = 'Tick box in our plugin';
const ada = { name: 'Ada', company: 'Acme' };
const agreed = (day: string) => ({ agreed_to_ads_on: day, ads_agreement: how });
const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

type List = { workspaceId: string; sheetId: string; rowIds: string[] };

async function openList(people: readonly TestLead[]) {
  const workspaceId = await createWorkspace(database);
  return createLeadList(database, { workspaceId, fields, leads: people });
}

async function findColumnId({ sheetId }: Pick<List, 'sheetId'>, field: LeadField) {
  const columns = await listLiveColumns(database, sheetId);
  return takeFirst(columns.filter((column) => column.field === field)).id;
}

async function type(
  list: List,
  value: string | null,
  { at = 0, field = 'agreed_to_ads_on' }: { at?: number; field?: LeadField } = {},
) {
  const { rowIds, workspaceId } = list;
  const columnId = await findColumnId(list, field);
  return editCell(database, {
    ...{ workspaceId, columnId, value },
    rowId: takeFirst(rowIds.slice(at)),
  });
}

async function readDates({ sheetId }: Pick<List, 'sheetId'>) {
  const rows = await database
    .select({ values: sheetRows.values, mark: sheetRows.deletedAgreementOn })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId))
    .orderBy(asc(sheetRows.position));
  return rows.map(({ mark, values }) => [values[3] ?? null, mark]);
}

async function removeColumn(list: List, field: LeadField = 'agreed_to_ads_on') {
  const { sheetId, workspaceId } = list;
  const columnId = await findColumnId(list, field);
  return deleteColumn(database, { workspaceId, sheetId, columnId });
}

async function importDates({ sheetId, workspaceId }: List, rows: readonly string[][]) {
  const { importId } = await importTestFile(database, {
    ...{ workspaceId, targets: fields.map(toField), destination: { listId: sheetId } },
    rows: toRows(rows),
  });
  return findImportResult(database, { workspaceId, importId, shownRejections: 0 });
}

test('a typed day is stored in one form', async () => {
  const list = await openList([ada]);

  const stored = [];
  for (const typed of ['13/04/2026', ' ٢٠٢٦/٠٤/٠٣ ', '3 April 2026', inDays(0)]) {
    expect(await type(list, typed)).toEqual({ status: 'saved', isDateDeleted: false });
    stored.push((await readDates(list))[0]?.[0]);
  }

  expect(stored).toEqual(['2026-04-13', '2026-04-03', '2026-04-03', inDays(0)]);
});

test.each([
  '03/04/2026',
  '31/02/2026',
  'yes',
  'last spring',
  '1999-12-31',
  '03/04/26',
  '0000-00-00',
  '-',
  'n/a',
  inDays(3),
])('a typed %j is refused, and the day that was there stays', async (typed) => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }]);

  expect(await type(list, typed)).toEqual({ status: 'not_a_date' });

  expect(await readDates(list)).toEqual([['2026-04-03', null]]);
});

test('any words are fine in another column, also as an answer', async () => {
  const list = await openList([ada]);

  for (const field of ['name', 'ads_agreement'] as const) {
    expect(await type(list, '03/04/2026', { field })).toEqual({
      ...{ status: 'saved', isDateDeleted: false },
    });
  }
  await type(list, 'No', { field: 'ads_agreement' });

  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { name: '03/04/2026', company: 'Acme', ads_agreement: 'No' },
  ]);
});

test('an emptied date leaves its day behind, and the latest one wins', async () => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }]);
  const steps: (string | null)[] = [' ', '2026-09-01', '2026-05-06', null, null, '2026-10-01'];

  const read = [];
  for (const typed of steps) {
    const edited = await type(list, typed);
    read.push([edited, (await readDates(list))[0]]);
  }

  const saved = (isDateDeleted: boolean) => ({ status: 'saved', isDateDeleted });
  expect(read).toEqual([
    [saved(true), [null, '2026-04-03']],
    [saved(false), ['2026-09-01', '2026-04-03']],
    [saved(false), ['2026-05-06', '2026-09-01']],
    [saved(true), [null, '2026-09-01']],
    [saved(false), [null, '2026-09-01']],
    [saved(false), ['2026-10-01', '2026-09-01']],
  ]);
});

test('a date from before that was never clear leaves the later of its days behind', async () => {
  const list = await openList([
    { ...ada, agreed_to_ads_on: '03/04/2026' },
    { name: 'Bob', agreed_to_ads_on: 'last spring' },
  ]);

  expect(await type(list, null)).toEqual({ status: 'saved', isDateDeleted: true });
  expect(await type(list, null, { at: 1 })).toEqual({ status: 'saved', isDateDeleted: true });

  expect(await readDates(list)).toEqual([
    [null, '2026-04-03'],
    [null, null],
  ]);
});

test('the same file cannot bring a deleted date back, also after the trash, but a later one can', async () => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }]);
  const file = (day: string) => [['Ada', 'Acme', day, how]];
  await type(list, null);

  expect(await importDates(list, file('2026-04-03'))).toMatchObject({ updatedCount: 0 });
  const { sheetId, workspaceId, rowIds } = list;
  await deleteLeads(database, {
    ...{ workspaceId, sheetId, selection: { kind: 'rows', rowIds } },
  });
  expect(await importDates(list, file('2026-04-03'))).toMatchObject({
    ...{ importedCount: 1, datedCount: 0 },
  });
  expect(await listRowsByField(database, sheetId)).toEqual([ada]);

  expect(await importDates(list, file('2026-09-01'))).toMatchObject({ updatedCount: 1 });
  expect(await listRowsByField(database, sheetId)).toEqual([{ ...ada, ...agreed('2026-09-01') }]);
});

test('a deleted column leaves the day of every row behind, also of rows in the trash', async () => {
  const list = await openList([
    { ...ada, ...agreed('2026-04-03') },
    { name: 'Bob', ...agreed('13/04/2026') },
    { name: 'Cleo', ads_agreement: how },
    { name: 'Dan', ...agreed('2026-05-06') },
    { name: 'Eve', agreed_to_ads_on: '03/04/2026' },
    { name: 'Fay', agreed_to_ads_on: 'yes' },
  ]);
  await database
    .update(sheetRows)
    .set({ deletedAgreementOn: '2026-09-01' })
    .where(eq(sheetRows.id, takeFirst(list.rowIds.slice(1))));
  await list.remove(3);

  expect(await removeColumn(list, 'ads_agreement')).toMatchObject({ deletedDateCount: 0 });
  expect(await removeColumn(list)).toMatchObject({ status: 'deleted', deletedDateCount: 4 });

  expect((await readDates(list)).map(([, mark]) => mark)).toEqual([
    ...['2026-04-03', '2026-09-01', null, '2026-05-06', '2026-04-03', null],
  ]);
  expect(
    await importDates(list, [
      ['Ada', 'Acme', '2026-04-03', how],
      ['Gus', 'Gold', '2026-04-03', how],
    ]),
  ).toMatchObject({ importedCount: 1, datedCount: 1, updatedCount: 0 });
});

test('a day that is typed while its column is deleted leaves its mark too', async () => {
  const list = await openList([{ ...ada, ...agreed('2026-04-03') }]);
  const held = Promise.withResolvers<true>();
  const finished = Promise.withResolvers<true>();
  const typing = database.transaction(async (transaction) => {
    await transaction
      .update(sheetRows)
      .set({ values: { 1: 'Ada', 3: '2026-10-01' } })
      .where(eq(sheetRows.sheetId, list.sheetId));
    held.resolve(true);
    await finished.promise;
  });
  await held.promise;
  const deleting = removeColumn(list);
  await waitForLockWaits(database, 1);
  finished.resolve(true);
  await typing;

  expect(await deleting).toMatchObject({ deletedDateCount: 1 });
  expect(await readDates(list)).toEqual([['2026-10-01', '2026-10-01']]);
});

test('a column with 50,000 dates is deleted within 10 seconds', async () => {
  const workspaceId = await createWorkspace(database);
  const { listId: sheetId } = await importTestFile(database, {
    ...{ workspaceId, targets: fields.map(toField) },
    rows: toRows(
      Array.from({ length: 50_000 }, (_, index) => [
        ...[`Lead ${String(index)}`, 'Acme', inDays(-1 - (index % 900)), how],
      ]),
    ),
  });
  await database
    .update(sheetRows)
    .set({ updatedAt: new Date() })
    .where(and(eq(sheetRows.sheetId, sheetId), eq(sheetRows.position, 1)));
  const started = Date.now();

  expect(await removeColumn({ workspaceId, sheetId, rowIds: [] })).toMatchObject({
    deletedDateCount: 50_000,
  });

  expect(Date.now() - started).toBeLessThan(10_000);
  const marked = and(eq(sheetRows.sheetId, sheetId), isNotNull(sheetRows.deletedAgreementOn));
  expect(await database.$count(sheetRows, marked)).toBe(50_000);
});

test('a workflow does not bring a deleted date back into its list', async () => {
  const source = await openList([{ ...ada, ...agreed('2026-04-03') }]);
  const { workspaceId } = source;
  const copyTo = async (target: List, from = source) => {
    await database.transaction((transaction) =>
      addLeadToList(transaction, {
        ...{ workspaceId, sheetId: from.sheetId, targetSheetId: target.sheetId },
        rowId: takeFirst(from.rowIds),
      }),
    );
    return listRowsByField(database, target.sheetId);
  };
  const readLiveMark = async ({ sheetId }: List) =>
    database
      .select({ on: sheetRows.deletedAgreementOn })
      .from(sheetRows)
      .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)));
  const openTarget = async (day: string) => {
    const people = [{ ...ada, ...agreed(day) }];
    const target = await createLeadList(database, { workspaceId, fields, leads: people });
    await type(target, null);
    await target.remove(0);
    return target;
  };

  const same = await openTarget('2026-04-03');
  expect(await copyTo(same)).toEqual([ada]);
  expect(await readLiveMark(same)).toEqual([{ on: '2026-04-03' }]);
  await database
    .update(sheetRows)
    .set({ values: {}, deletedAgreementOn: null })
    .where(and(eq(sheetRows.sheetId, same.sheetId), isNotNull(sheetRows.deletedAt)));
  expect(await importDates(same, [['Ada', 'Acme', '2026-04-03', how]])).toMatchObject({
    updatedCount: 0,
  });

  const older = await openTarget('2026-03-01');
  expect(await copyTo(older)).toEqual([{ ...ada, ...agreed('2026-04-03') }]);
  expect(await readLiveMark(older)).toEqual([{ on: '2026-03-01' }]);

  const plain = await createLeadList(database, { workspaceId, fields, leads: [ada] });
  const undated = await openTarget('2026-05-06');
  expect(await copyTo(undated, plain)).toEqual([ada]);
  expect(await readLiveMark(undated)).toEqual([{ on: '2026-05-06' }]);
});

test('a workflow does not bring back a date that is gone from another lead of the person', async () => {
  const people = [{ ...ada, work_email: 'ada@x.example', ...agreed('2026-04-03') }];
  const workspaceId = await createWorkspace(database);
  const own = [...fields, 'work_email'] as const;
  const open = (who = people) => createLeadList(database, { workspaceId, fields: own, leads: who });
  const copy = async (source: List, target: List) =>
    database.transaction((transaction) =>
      addLeadToList(transaction, {
        ...{ workspaceId, sheetId: source.sheetId, targetSheetId: target.sheetId },
        rowId: takeFirst(source.rowIds),
      }),
    );
  const target = await open();
  await type(target, null);

  expect(await copy(await open(), target)).toBe('added');
  expect(await readDates(target)).toEqual([
    [null, '2026-04-03'],
    [null, '2026-04-03'],
  ]);

  const later = people.map((person) => ({ ...person, ...agreed('2026-04-04') }));
  expect(await copy(await open(later), target)).toBe('added');
  expect((await readDates(target))[2]).toEqual(['2026-04-04', '2026-04-03']);
});

test('a deleted date leaves the index, and the audience reads the list again', async () => {
  const list = await createLinkedAudience(database);
  const { sheetId, workspaceId } = list;
  const indexAll = async () => {
    while ((await indexLeadChanges(database)).hasMore) {
      await Promise.resolve();
    }
  };
  await importDates({ workspaceId, sheetId, rowIds: [] }, [['Ada', 'Acme', '2026-04-03', how]]);
  await indexAll();
  const [row] = await database
    .select({ id: leads.rowId })
    .from(leads)
    .where(and(eq(leads.sheetId, sheetId), isNotNull(leads.agreedToAdsOn)));
  const later = new Date(Date.now() + 20 * minute);
  await database
    .update(audienceTargets)
    .set({ listReadAt: new Date(), syncedRevision: 1, requestedRevision: 1 })
    .where(eq(audienceTargets.id, list.targetId));
  await database
    .update(sheetStats)
    .set({ changedAt: new Date(Date.now() - 60 * minute) })
    .where(eq(sheetStats.sheetId, sheetId));
  const readRevision = async () => {
    await requestChangedLists(database, later);
    const [target] = await database
      .select({ revision: audienceTargets.requestedRevision })
      .from(audienceTargets)
      .where(eq(audienceTargets.id, list.targetId));
    return target?.revision;
  };
  expect(await readRevision()).toBe(1);

  await type({ workspaceId, sheetId, rowIds: [row?.id ?? ''] }, null);
  await indexAll();

  expect(
    await database
      .select({ on: leads.agreedToAdsOn })
      .from(leads)
      .where(eq(leads.rowId, row?.id ?? '')),
  ).toEqual([{ on: null }]);
  expect(await readRevision()).toBe(2);
});
