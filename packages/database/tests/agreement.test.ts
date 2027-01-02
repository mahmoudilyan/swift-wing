import { randomUUID } from 'node:crypto';
import { decideBranch } from '@swift-wing/shared';
import type { LeadField, RuleGroup } from '@swift-wing/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  createEmptyList,
  editCell,
  emptyDeletedValues,
  indexLeadChanges,
  listColumns,
  readWorkflowLeads,
} from '../src/index.ts';
import { createLeadList as createListOfLeads } from '../src/queries/live-lists.ts';
import { addLeadToList } from '../src/queries/move-lead.ts';
import { addSignalLead } from '../src/queries/signal-leads.ts';
import { leads, sheetColumns, sheetRows } from '../src/schema/index.ts';
import { describeCompany, saveCompanies, startCompanyBuild } from './company-build.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { describePeople, savePage, startTestBuild } from './people-build.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const fields = ['name', 'agreed_to_ads_on', 'ads_agreement'] as const;
const agreement = ['agreed_to_ads_on', 'ads_agreement'] as const;
const how = 'Tick box in our plugin, https://shop.example/terms';
const ada = { name: 'Ada', agreed_to_ads_on: '2026-04-03', ads_agreement: how };
const everybody: RuleGroup = {
  ...{ kind: 'group', id: 'all', match: 'all' },
  rules: [{ kind: 'rule', id: 'name', field: 'name', operator: 'is_not_empty', values: [] }],
};

async function indexAll() {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}

async function readAgreements(sheetId: string) {
  const rows = await database
    .select({ on: leads.agreedToAdsOn, how: leads.adsAgreement })
    .from(leads)
    .innerJoin(sheetRows, eq(sheetRows.id, leads.rowId))
    .where(eq(leads.sheetId, sheetId))
    .orderBy(sheetRows.position);
  return rows.map(({ on, how: answer }) => [on, answer]);
}

async function findColumnId(sheetId: string, field: LeadField) {
  return takeFirst(
    (await listColumns(database, sheetId)).filter((column) => column.field === field),
  ).id;
}

async function saveLeads(workspaceId: string, isLive: boolean) {
  const result = await createListOfLeads(database, {
    ...{ workspaceId, requestId: randomUUID(), name: 'Everybody', isLive },
    rules: everybody,
  });
  if (result.status !== 'created') {
    throw new Error(result.status);
  }
  return result.listId;
}

async function addAgreementColumns(sheetId: string) {
  await database.insert(sheetColumns).values(
    agreement.map((field, index) => ({
      ...{ sheetId, field, name: field, kind: 'text' as const },
      ...{ key: 50 + index, position: 50 + index },
    })),
  );
}

const unclear = [
  ...['yes', 'true', '03/04/2026', '31/02/2026', '03/04/26', '1447-09-15', '1999-12-31'],
  ...['n/a', 'last year', '9999-12-31'],
];

test('an imported day counts only when it can be read in one way', async () => {
  const workspaceId = await createWorkspace(database);
  const days = [
    '2026-04-03',
    '13/04/2026',
    ' ٢٠٢٦/٠٤/٠٣ ',
    '2026-04-03T22:10:00-11:00',
    ...unclear,
  ];
  const { listId } = await importTestFile(database, {
    workspaceId,
    targets: fields.map(toField),
    rows: toRows(days.map((day, index) => [`Person ${index}`, day, how])),
  });
  await indexAll();

  expect(await readAgreements(listId)).toEqual([
    ...['2026-04-03', '2026-04-13', '2026-04-03', '2026-04-03'].map((day) => [day, how]),
    ...unclear.map(() => [null, how]),
  ]);
});

test('an answer that names no way is no answer', async () => {
  const workspaceId = await createWorkspace(database);
  const answers = ['No', 'false', 'Yes', 'لا', '\u200F', '\u200B', '-', how];
  const { listId } = await importTestFile(database, {
    workspaceId,
    targets: fields.map(toField),
    rows: toRows(answers.map((answer, index) => [`Person ${index}`, '2026-04-03', answer])),
  });
  await indexAll();

  expect(await readAgreements(listId)).toEqual([
    ...answers.slice(0, -1).map(() => ['2026-04-03', null]),
    ['2026-04-03', how],
  ]);
});

test('a rule of a workflow reads the day and the answer as a saved search does', async () => {
  const workspaceId = await createWorkspace(database);
  const { rowIds, sheetId } = await createLeadList(database, {
    ...{ workspaceId, fields },
    leads: [
      { ...ada, agreed_to_ads_on: '3 April 2026' },
      ...unclear.map((day) => ({ name: 'Bob', agreed_to_ads_on: day, ads_agreement: 'No' })),
    ],
  });
  const isFilled = (field: LeadField) => ({
    join: 'and' as const,
    rules: [
      {
        ...{ id: field, field: { kind: 'field' as const, field } },
        ...{
          operator: 'is_not' as const,
          value: { kind: 'state' as const, state: 'empty' as const },
        },
      },
    ],
  });

  const found = await readWorkflowLeads(database, { workspaceId, sheetId, rowIds });
  const facts = found?.leads.map((lead) => lead.facts) ?? [];

  expect(facts[0]?.fields).toMatchObject({ agreed_to_ads_on: '2026-04-03', ads_agreement: how });
  for (const field of agreement) {
    expect(facts.map((lead) => decideBranch(isFilled(field), lead).branch)).toEqual([
      'yes',
      ...unclear.map(() => 'no'),
    ]);
  }
});

test('a typed day counts in the same way, and is gone when the cell is emptied', async () => {
  const workspaceId = await createWorkspace(database);
  const { rowIds, sheetId } = await createLeadList(database, { workspaceId, fields, leads: [ada] });
  const columnId = await findColumnId(sheetId, 'agreed_to_ads_on');
  const edit = async (value: string | null) => {
    await editCell(database, { workspaceId, rowId: takeFirst(rowIds), columnId, value });
    await indexAll();
    return (await readAgreements(sheetId))[0]?.[0];
  };
  const days = ['2026-05-06', ...unclear, '3 April 2026', null, ...unclear];

  const read = [];
  for (const day of days) {
    read.push(await edit(day));
  }

  expect(read).toEqual([
    ...['2026-05-06', ...unclear.map(() => '2026-05-06')],
    ...['2026-04-03', null, ...unclear.map(() => null)],
  ]);
});

test('a day that has started nowhere yet is no agreement', async () => {
  const workspaceId = await createWorkspace(database);
  const inDays = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const { sheetId } = await createLeadList(database, {
    ...{ workspaceId, fields },
    leads: [
      { name: 'Ada', agreed_to_ads_on: inDays(0) },
      { name: 'Bob', agreed_to_ads_on: inDays(2) },
    ],
  });
  await indexAll();

  expect(await readAgreements(sheetId)).toEqual([
    [inDays(0), null],
    [null, null],
  ]);
});

test('a consent date that the customer keeps in an own column is no agreement', async () => {
  const workspaceId = await createWorkspace(database);
  const { listId } = await importTestFile(database, {
    workspaceId,
    targets: [toField('name'), { kind: 'new', name: 'Agreed to ads on' }],
    rows: toRows([['Ada', '2026-04-03']]),
  });
  const target = await createLeadList(database, { workspaceId, fields, leads: [] });
  const [row] = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, listId));
  await database.transaction((transaction) =>
    addLeadToList(transaction, {
      ...{ workspaceId, sheetId: listId, rowId: row?.id ?? '' },
      targetSheetId: target.sheetId,
    }),
  );
  await indexAll();

  expect(await readAgreements(listId)).toEqual([[null, null]]);
  expect(await readAgreements(target.sheetId)).toEqual([[null, null]]);
  expect(await listRowsByField(database, target.sheetId)).toEqual([{ name: 'Ada' }]);
});

test('a workflow copies the day and the answer with the lead', async () => {
  const workspaceId = await createWorkspace(database);
  const source = await createLeadList(database, { workspaceId, fields, leads: [ada] });
  const targetSheetId = randomUUID();
  await createEmptyList(database, { workspaceId, requestId: targetSheetId, name: 'Target' });

  await database.transaction((transaction) =>
    addLeadToList(transaction, {
      ...{ workspaceId, sheetId: source.sheetId, targetSheetId },
      rowId: takeFirst(source.rowIds),
    }),
  );
  await indexAll();

  expect(await listRowsByField(database, targetSheetId)).toEqual([ada]);
  expect(await readAgreements(targetSheetId)).toEqual([['2026-04-03', how]]);
});

test('a saved search has the day as it was read, and follows it', async () => {
  const workspaceId = await createWorkspace(database);
  const bob = { name: 'Bob', agreed_to_ads_on: 'yes', ads_agreement: how };
  const source = await createLeadList(database, {
    ...{ workspaceId, fields },
    leads: [{ ...ada, agreed_to_ads_on: '3 April 2026' }, bob],
  });
  await indexAll();
  const copied = [ada, { name: 'Bob', ads_agreement: how }];
  const savedId = await saveLeads(workspaceId, true);
  expect(await listRowsByField(database, savedId)).toEqual(copied);

  await source.edit(0, { name: 'Ada', ads_agreement: how });
  await source.edit(1, { ...bob, agreed_to_ads_on: '2026-05-01' });
  await indexAll();

  expect(await listRowsByField(database, savedId)).toEqual([
    { name: 'Ada', ads_agreement: how },
    { ...bob, agreed_to_ads_on: '2026-05-01' },
  ]);
});

test('a list made once from a search copies the day and the answer', async () => {
  const workspaceId = await createWorkspace(database);
  await createLeadList(database, { workspaceId, fields, leads: [ada] });
  await indexAll();

  const copyId = await saveLeads(workspaceId, false);
  await indexAll();

  expect(await listRowsByField(database, copyId)).toEqual([ada]);
  expect(await readAgreements(copyId)).toEqual([['2026-04-03', how]]);
});

test('a saved search from before the change gets both columns with its next update', async () => {
  const workspaceId = await createWorkspace(database);
  const source = await createLeadList(database, { workspaceId, fields, leads: [ada] });
  await indexAll();
  const savedId = await saveLeads(workspaceId, true);
  const before = await listColumns(database, savedId);
  await database
    .delete(sheetColumns)
    .where(and(eq(sheetColumns.sheetId, savedId), inArray(sheetColumns.field, [...agreement])));
  await database
    .update(sheetRows)
    .set({ values: { 1: 'Ada' } })
    .where(eq(sheetRows.sheetId, savedId));

  await source.edit(0, { ...ada, name: 'Ada Lane' });
  await indexAll();
  await source.edit(0, ada);
  await indexAll();

  expect((await listColumns(database, savedId)).map(({ field }) => field)).toEqual(
    before.map(({ field }) => field),
  );
  expect(await listRowsByField(database, savedId)).toEqual([ada]);
});

test('no search and no signal writes an agreement, also when the list has the columns', async () => {
  const workspaceId = await createWorkspace(database);
  const people = await startTestBuild(database, { workspaceId });
  const stores = await startCompanyBuild(database, { workspaceId });
  const hits = await createLeadList(database, { workspaceId, fields, leads: [] });
  await addAgreementColumns(people.listId);
  await addAgreementColumns(stores.listId);

  await savePage(database, people.buildId, describePeople(1, 2), { country: 'Germany' });
  await saveCompanies(database, stores.buildId, [describeCompany(1)]);
  await database.transaction((transaction) =>
    addSignalLead(
      transaction,
      { workspaceId, sheetId: hits.sheetId },
      { lead: { company: null, person: { name: 'Ada', email: 'ada@acme.com' } }, isHeld: false },
    ),
  );
  await indexAll();

  for (const sheetId of [people.listId, stores.listId, hits.sheetId]) {
    const rows = await listRowsByField(database, sheetId);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.flatMap((row) => agreement.filter((field) => field in row))).toEqual([]);
    expect(await readAgreements(sheetId)).toEqual(rows.map(() => [null, null]));
  }
});

test('the day that somebody deleted stays with its row, and goes with its contents', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, { workspaceId, fields, leads: [ada, ada] });
  await database
    .update(sheetRows)
    .set({ deletedAgreementOn: '2026-04-03' })
    .where(eq(sheetRows.sheetId, sheetId));
  await database
    .update(sheetRows)
    .set({ deletedAt: new Date('2026-10-01T00:00:00Z') })
    .where(and(eq(sheetRows.sheetId, sheetId), eq(sheetRows.position, 1)));

  await emptyDeletedValues(database, { before: new Date('2026-11-01T00:00:00Z') });

  const rows = await database
    .select({ on: sheetRows.deletedAgreementOn })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId))
    .orderBy(sheetRows.position);
  expect(rows).toEqual([{ on: null }, { on: '2026-04-03' }]);
});
