import { randomUUID } from 'node:crypto';
import { listColumns, listLeads, listLiveColumns, renameColumn } from '@swift-wing/database';
import {
  createdSchema,
  emptyLeadView,
  importCheckSchema,
  importResultSchema,
  leftOutRowsSchema,
} from '@swift-wing/shared';
import type { AgreementPart, ImportColumn } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createImportForm, openListApi } from '../../tests/open-list-api.ts';
import type { TestWorkspace } from '../../tests/open-list-api.ts';

const { database, openWorkspace } = await openListApi();
const how = 'Tick box in our plugin, https://shop.example/terms';
const name: ImportColumn = { index: 0, target: { kind: 'field', field: 'name' } };
const company: ImportColumn = { index: 1, target: { kind: 'field', field: 'company' } };
const date = (index: number): ImportColumn => ({
  index,
  target: { kind: 'field', field: 'agreed_to_ads_on' },
});
const answer = (index: number): ImportColumn => ({
  index,
  target: { kind: 'field', field: 'ads_agreement' },
});
const ordinary = (index: number, called: string): ImportColumn => ({
  index,
  target: { kind: 'new', name: called },
});

type Fields = {
  columns: readonly ImportColumn[];
  agreement?: Partial<AgreementPart> | undefined;
  listId?: string;
};

function send(workspace: TestWorkspace, lines: readonly string[], fields: Fields) {
  const { agreement, columns, listId } = fields;
  const part = { purpose: 'ads', order: null, how: null, ...agreement };
  const form = createImportForm(lines.join('\n'), {
    ...{ requestId: randomUUID(), columns },
    ...(listId === undefined ? { name: 'Shops' } : { listId }),
    ...(agreement === undefined ? {} : { agreement: part }),
  });
  return workspace.send('POST', '/imports', form);
}

async function importFile(workspace: TestWorkspace, lines: readonly string[], fields: Fields) {
  const answered = await send(workspace, lines, fields);
  expect(answered).toMatchObject({ status: 201 });
  const { id } = createdSchema.parse(answered.body);
  return workspace.read(importResultSchema, 'GET', `/imports/${id}`);
}

async function readLeads({ workspaceId }: TestWorkspace, listId: string) {
  const list = { workspaceId, sheetId: listId, view: emptyLeadView };
  const columns = await listLiveColumns(database, listId);
  const page = await listLeads(database, { ...list, offset: 0, limit: 100 });
  return page?.leads.map(({ values }) =>
    Object.fromEntries(
      columns.flatMap(({ key, name: called }) =>
        values[key] === undefined ? [] : [[called, values[key]]],
      ),
    ),
  );
}

const refused = (error: string) => ({ status: 400, body: { error } });

test('the check says which columns hold dates and answers, and which date is unclear', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Consent date,Changed,How',
    'Ada,Acme,03/04/2026,03/04/2026,Yes',
    'Bob,Birch,05/06/2026,13/04/2026,',
    'Cleo,Cedar,13/04/2026',
  ];

  const { columns } = await workspace.read(
    importCheckSchema,
    'POST',
    '/imports/check',
    createImportForm(lines.join('\n')),
  );

  expect(
    columns.map(({ holdsAnswers, holdsDates, unclearDate }) => [
      holdsAnswers,
      holdsDates,
      unclearDate,
    ]),
  ).toEqual([
    [true, false, null],
    [true, false, null],
    [true, true, '03/04/2026'],
    [true, true, null],
    [false, false, null],
  ]);
});

test('stores the day and the typed answer, and counts what it could not read', async () => {
  const workspace = await openWorkspace();
  const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

  const result = await importFile(
    workspace,
    [
      'Name,Company,Agreed to ads on',
      'Ada,Acme,03/04/2026',
      'Bob,Birch,yes',
      `Cleo,Cedar,${soon}`,
      'Dan,Dune,',
      'Eve,Elm,-',
      'Fay,Fir,3 April 2026',
    ],
    { columns: [name, company, date(2)], agreement: { order: 'month_first', how: ` ${how} ` } },
  );

  expect(result).toMatchObject({
    ...{ importedCount: 6, datedCount: 2, unreadDateCount: 2, updatedCount: 0 },
  });
  const agreed = (day: string) => ({ 'Agreed to ads on': day, 'How they agreed to ads': how });
  expect(await readLeads(workspace, result.listId)).toEqual([
    { Name: 'Ada', Company: 'Acme', ...agreed('2026-03-04') },
    { Name: 'Bob', Company: 'Birch' },
    { Name: 'Cleo', Company: 'Cedar' },
    { Name: 'Dan', Company: 'Dune' },
    { Name: 'Eve', Company: 'Elm' },
    { Name: 'Fay', Company: 'Fir', ...agreed('2026-04-03') },
  ]);
});

test('the answer of a row wins, and a row without any answer gets no date', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Agreed to ads on,How they agreed to ads',
    'Ada,Acme,2026-04-03,Fair in Riyadh',
    'Bob,Birch,2026-04-03,',
    'Cleo,Cedar,2026-04-03,Yes',
    'Dan,Dune,,Fair in Riyadh',
  ];
  const columns = [name, company, date(2), answer(3)];
  const read = async (agreement?: Partial<AgreementPart>) => {
    const { datedCount, listId } = await importFile(workspace, lines, { columns, agreement });
    const leads = await readLeads(workspace, listId);
    return [
      datedCount,
      ...(leads ?? []).map((lead) => [lead['Agreed to ads on'], lead['How they agreed to ads']]),
    ];
  };

  expect(await read()).toEqual([
    1,
    ['2026-04-03', 'Fair in Riyadh'],
    [undefined, undefined],
    [undefined, 'Yes'],
    [undefined, 'Fair in Riyadh'],
  ]);
  expect(await read({ how })).toEqual([
    3,
    ['2026-04-03', 'Fair in Riyadh'],
    ['2026-04-03', how],
    ['2026-04-03', how],
    [undefined, 'Fair in Riyadh'],
  ]);
});

test('refuses a date as long as a question is open', async () => {
  const workspace = await openWorkspace();
  const consent = ['Name,Company,Consent date', 'Ada,Acme,03/04/2026'];
  const open = (columns: readonly ImportColumn[], agreement?: Partial<AgreementPart>) =>
    send(workspace, consent, { columns, agreement });
  const dated = [name, company, date(2)];

  expect(await open(dated)).toEqual(refused('Choose what they agreed to.'));
  expect(await open([name, company, ordinary(2, 'Consent date')])).toEqual(
    refused('Choose what they agreed to.'),
  );
  expect(await open(dated, {})).toEqual(
    refused('Choose how to read this date. Say how they agreed.'),
  );
  expect(await open(dated, { order: 'day_first' })).toEqual(refused('Say how they agreed.'));
  expect(await open(dated, { order: 'day_first', how: 'Yes' })).toEqual(
    refused('Yes or no is not enough. Say how they agreed.'),
  );
  const invalid = refused('The request is not valid.');
  expect(await open(dated, { order: 'day_first', how: ' ' })).toEqual(invalid);
  expect(await open(dated, { order: 'day_first', how: 'x'.repeat(301) })).toEqual(invalid);
  expect(await workspace.send('GET', '/lists')).toMatchObject({ body: { totalCount: 0 } });

  expect(
    await send(workspace, ['Name,Company,Agreed to ads on', 'Ada,Acme,2026-04-03'], {
      columns: dated,
    }),
  ).toEqual(refused('Say how they agreed.'));
  expect(
    await send(workspace, ['Name,Company,Ads consent date,How', 'Ada,Acme,2026-04-03,Yes'], {
      columns: [...dated, answer(3)],
    }),
  ).toEqual(refused('Say how they agreed.'));
});

test('only emails stores nothing about it, not even in a column of its own', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Consent date,Consent source,Notes',
    'Ada,Acme,03/04/2026,Newsletter form,Met in May',
  ];
  const notes = ordinary(4, 'Notes');
  const source = ordinary(3, 'Consent source');

  for (const columns of [
    [name, company, ordinary(2, 'Consent date'), source, notes],
    [name, company, date(2), answer(3), notes],
  ]) {
    const result = await importFile(workspace, lines, {
      columns,
      agreement: { purpose: 'emails', how },
    });

    expect(result).toMatchObject({ importedCount: 1, datedCount: 0, unreadDateCount: 0 });
    const stored = await listColumns(database, result.listId);
    expect(stored.map(({ name: called }) => called)).toEqual(['Name', 'Company', 'Notes']);
    expect(await readLeads(workspace, result.listId)).toEqual([
      { Name: 'Ada', Company: 'Acme', Notes: 'Met in May' },
    ]);
  }
});

test('only emails also keeps the agreement out of the rows that were left out', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Signed,Consent date,Notes',
    ',Acme,2026-04-03,2026-04-04,Met in May',
    'Bob,Birch,2026-04-03,2026-04-04,First',
    'Bob,Birch,2026-04-05,2026-04-06,Again',
  ];
  const sent = await send(workspace, lines, {
    columns: [name, company, date(2), ordinary(4, 'Notes')],
    agreement: { purpose: 'emails' },
  });
  const { id } = createdSchema.parse(sent.body);

  expect(await workspace.read(leftOutRowsSchema, 'GET', `/imports/${id}/left-out`)).toMatchObject({
    columns: ['Name', 'Company', 'Notes', 'Why it was left out'],
    rows: [
      ['', 'Acme', 'Met in May', 'No name'],
      ['Bob', 'Birch', 'Again', 'Same person as line 3'],
    ],
  });
});

test('a clear date in the column decides the order, also against the answer', async () => {
  const workspace = await openWorkspace();

  const { listId } = await importFile(
    workspace,
    ['Name,Company,Agreed to ads on', 'Ada,Acme,03/04/2026', 'Bob,Birch,13/04/2026'],
    { columns: [name, company, date(2)], agreement: { order: 'month_first', how } },
  );

  expect((await readLeads(workspace, listId))?.map((lead) => lead['Agreed to ads on'])).toEqual([
    '2026-04-03',
    '2026-04-13',
  ]);
});

test('people who are in the list get their date, also under a name that somebody gave the column', async () => {
  const workspace = await openWorkspace();
  const { listId } = await importFile(
    workspace,
    ['Name,Company,Agreed to ads on', 'Ada,Acme,', 'Bob,Birch,2026-04-02'],
    { columns: [name, company, date(2)], agreement: { how: 'Fair in Riyadh' } },
  );
  const column = (await listColumns(database, listId)).find(
    ({ field }) => field === 'agreed_to_ads_on',
  );
  const lines = [
    'Name,Company,Newsletter opt-in date',
    'ada,ACME,2026-04-03',
    'Bob,Birch,2026-04-03',
    'Cleo,Cedar,2026-04-03',
  ];
  const columnId = column?.id ?? '';
  await renameColumn(database, {
    ...{ workspaceId: workspace.workspaceId, sheetId: listId },
    ...{ columnId, name: 'Newsletter opt-in date' },
  });
  const byId: ImportColumn = { index: 2, target: { kind: 'column', columnId } };

  for (const target of [date(2), byId]) {
    expect(await send(workspace, lines, { columns: [name, company, target], listId })).toEqual(
      refused('Choose what they agreed to.'),
    );
  }
  const result = await importFile(workspace, lines, {
    ...{ columns: [name, company, byId], listId },
    agreement: { how },
  });

  expect(result).toMatchObject({
    ...{ importedCount: 1, rejectedCount: 2, datedCount: 1, unreadDateCount: 0, updatedCount: 2 },
  });
  const agreed = { 'Newsletter opt-in date': '2026-04-03', 'How they agreed to ads': how };
  expect(await readLeads(workspace, listId)).toEqual([
    { Name: 'Ada', Company: 'Acme', ...agreed },
    { Name: 'Bob', Company: 'Birch', ...agreed },
    { Name: 'Cleo', Company: 'Cedar', ...agreed },
  ]);
});
