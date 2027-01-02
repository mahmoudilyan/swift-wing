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
  const part = { purpose: 'ads', order: null, how: null, ignored: [], ...agreement };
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
    'Name,Company,Consent date,Changed,How,Opted out of SMS,Status',
    'Ada,Acme,03/04/2026,03/04/2026,Yes,Yes,Subscribed',
    'Bob,Birch,05/06/2026,13/04/2026,No,No,Unsubscribed',
    'Cleo,Cedar,05/06/2026,13/04/2026,,By phone,Cleaned',
    'Dan,Dune,13/04/2026',
  ];

  const { columns } = await workspace.read(
    importCheckSchema,
    'POST',
    '/imports/check',
    createImportForm(lines.join('\n')),
  );

  expect(
    columns.map(({ holdsAnswers, holdsDates, noCount, refusalCount, unclearDate }) => [
      holdsAnswers,
      holdsDates,
      unclearDate,
      noCount,
      refusalCount,
    ]),
  ).toEqual([
    [true, false, null, 0, null],
    [true, false, null, 0, null],
    [true, true, '03/04/2026', 0, 0],
    [true, true, null, 0, null],
    [false, false, null, 1, null],
    [true, false, null, 1, 2],
    [true, false, null, 1, 2],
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

test('a row that says no gets no date, whatever was typed, also for people in the list', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Agreed to ads on,How they agreed to ads',
    'Ada,Acme,2026-04-03,No',
    'Bob,Birch,2026-04-03,false',
    'Cleo,Cedar,2026-04-03,لا',
    'Dan,Dune,2026-04-03,0',
    'Eve,Elm,2026-04-03,',
    'Fay,Fir,2026-04-03,Yes',
  ];
  const agreement = { how };

  const fresh = await importFile(workspace, lines, {
    ...{ agreement, columns: [name, company, date(2), answer(3)] },
  });

  expect(fresh).toMatchObject({ importedCount: 6, datedCount: 2, refusedCount: 4 });
  const agreed = { 'Agreed to ads on': '2026-04-03', 'How they agreed to ads': how };
  expect(await readLeads(workspace, fresh.listId)).toEqual([
    { Name: 'Ada', Company: 'Acme', 'How they agreed to ads': 'No' },
    { Name: 'Bob', Company: 'Birch', 'How they agreed to ads': 'false' },
    { Name: 'Cleo', Company: 'Cedar', 'How they agreed to ads': 'لا' },
    { Name: 'Dan', Company: 'Dune', 'How they agreed to ads': '0' },
    { Name: 'Eve', Company: 'Elm', ...agreed },
    { Name: 'Fay', Company: 'Fir', ...agreed },
  ]);

  const { listId } = await importFile(workspace, ['Name,Company', 'Ada,Acme', 'Eve,Elm'], {
    columns: [name, company],
  });
  const known = await importFile(workspace, lines, {
    ...{ agreement, listId, columns: [name, company, date(2), answer(3)] },
  });
  expect(known).toMatchObject({ importedCount: 4, updatedCount: 1, refusedCount: 4 });
  expect((await readLeads(workspace, listId))?.slice(0, 2)).toEqual([
    { Name: 'Ada', Company: 'Acme' },
    { Name: 'Eve', Company: 'Elm', ...agreed },
  ]);
});

test('reads every column about consent, also one that is left out, unless it is unticked', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Ads consent,Consent withdrawn on,Ads consent date,Email opt-in',
    'Ada,Acme,No,,2026-04-03,Yes',
    'Bob,Birch,Yes,2026-09-01,2026-04-03,Yes',
    'Cleo,Cedar,Yes,2026-03-01,2026-04-03,No',
    'Dan,Dune,Yes,,2026-04-03,',
    'Eve,Elm,Pending,,2026-04-03,Yes',
  ];
  const read = async (ignored: number[]) => {
    const result = await importFile(workspace, lines, {
      ...{ agreement: { how, ignored }, columns: [name, company, date(4)] },
    });
    const leads = await readLeads(workspace, result.listId);
    return [
      result.datedCount,
      result.refusedCount,
      result.unansweredCount,
      (leads ?? []).flatMap((lead) => ('Agreed to ads on' in lead ? [lead['Name']] : [])),
    ];
  };

  expect(await read([])).toEqual([1, 4, 0, ['Dan']]);
  expect(await read([5])).toEqual([2, 3, 0, ['Cleo', 'Dan']]);
  expect(await read([2, 3, 5])).toEqual([5, 0, 0, ['Ada', 'Bob', 'Cleo', 'Dan', 'Eve']]);
});

test('a clear no in a cell makes a column count under any name, for the check and the import', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Ads consent date,Status,Stage,السماح بالإعلانات',
    'Ada,Acme,2026-04-03,Subscribed,Won,نعم',
    'Bob,Birch,2026-04-03,Unsubscribed,Lost,نعم',
    'Cleo,Cedar,2026-04-03,,Won,لا',
    'Dan,Dune,2026-04-03,,Won,',
  ];
  const columns = [name, company, date(2)];
  const read = async (ignored: number[]) => {
    const result = await importFile(workspace, lines, { columns, agreement: { how, ignored } });
    return [result.datedCount, result.refusedCount];
  };

  const check = await workspace.read(
    importCheckSchema,
    'POST',
    '/imports/check',
    createImportForm(lines.join('\n')),
  );

  expect(check.columns.slice(3).map(({ refusalCount }) => refusalCount)).toEqual([1, null, 1]);
  expect(await read([])).toEqual([2, 2]);
  expect(await read([3])).toEqual([3, 1]);
  expect(await read([3, 5])).toEqual([4, 0]);
  expect(await send(workspace, lines, { columns, agreement: { how, ignored: [4] } })).toEqual(
    refused('The request is not valid.'),
  );
});

test.each([
  ['إذن بالإعلانات', 'لا'],
  ['الإذن', 'لا'],
  ['الحالة', 'لا أوافق'],
  ['Status', 'Withdrew consent'],
  ['Consent (yes/no/pending)', 'No'],
  ['I agree to receive ads, I can unsubscribe at any time', 'No'],
  ['Social media ads', 'No'],
])('the check shows the column %j with %j, and the import gives no date', async (header, no) => {
  const workspace = await openWorkspace();
  const lines = [`Name,Company,Consent date,"${header}"`, `Ada,Acme,2026-04-03,${no}`];
  const form = createImportForm(lines.join('\n'));

  const check = await workspace.read(importCheckSchema, 'POST', '/imports/check', form);

  expect(check.columns[3]).toMatchObject({ refusalCount: 1 });
  expect(
    await importFile(workspace, lines, { columns: [name, company, date(2)], agreement: { how } }),
  ).toMatchObject({ datedCount: 0, refusedCount: 1 });
});

test('takes only columns about consent for unticked ones', async () => {
  const workspace = await openWorkspace();
  const lines = [
    'Name,Company,Ads consent date,How they agreed to ads,Ads consent',
    'Ada,Acme,2026-04-03,No,No',
  ];
  const columns = [name, company, date(2), answer(3)];
  const invalid = refused('The request is not valid.');
  const ignore = (ignored: number[], agreement: Partial<AgreementPart> = {}) =>
    send(workspace, lines, { columns, agreement: { how, ...agreement, ignored } });

  for (const ignored of [[0], [2], [3], [5], [-1], [1.5], [4, 4], [4, 2]]) {
    expect(await ignore(ignored)).toEqual(invalid);
  }
  expect(await ignore([4], { purpose: 'emails' })).toEqual(invalid);
  expect(
    await send(workspace, lines, {
      ...{ agreement: { ignored: [4] }, columns: [name, company, ordinary(4, 'Consent')] },
    }),
  ).toEqual(invalid);
  expect(await workspace.send('GET', '/lists')).toMatchObject({ body: { totalCount: 0 } });

  const result = await importFile(workspace, lines, {
    ...{ agreement: { how, ignored: [4] }, columns },
  });
  expect(result).toMatchObject({ datedCount: 0, refusedCount: 1 });
});

test('a no in other words gives no date, and no way of agreeing', async () => {
  const workspace = await openWorkspace();
  const people = ['Ada,Acme', 'Bob,Birch', 'Cleo,Cedar', 'Dan,Dune', 'Eve,Elm'];
  const read = async (header: string, chosen: ImportColumn[], values: string[]) => {
    const lines = [
      `Name,Company,${header},Ads consent date`,
      ...people.map((person, index) => `${person},${String(values[index])},2026-04-03`),
    ];
    const result = await importFile(workspace, lines, {
      ...{ agreement: { how }, columns: [name, company, ...chosen, date(3)] },
    });
    expect(result).toMatchObject({ importedCount: 5, datedCount: 1, refusedCount: 4 });
    const leads = await readLeads(workspace, result.listId);
    return leads?.map((lead) => lead['Agreed to ads on']);
  };
  const onlyLast = [undefined, undefined, undefined, undefined, '2026-04-03'];
  const noes = ['Not accepted', 'لم توافق', 'Never subscribed', 'Accept/reject banner'];

  expect(await read('Ads consent', [], [...noes, 'Accepted'])).toEqual(onlyLast);
  expect(
    await read('How they agreed to ads', [answer(2)], [...noes, 'Accepted at checkout']),
  ).toEqual(onlyLast);
});

test('only a clear never, an empty date or a day to come leaves the date of a column about the end', async () => {
  const workspace = await openWorkspace();

  const result = await importFile(
    workspace,
    [
      'Name,Company,Consent expires on,Ads consent date,Consent withdrawn at',
      'Ada,Acme,Never,2026-04-03,',
      'Bob,Birch,,2026-04-03,0000-00-00 00:00:00',
      'Cleo,Cedar,2099-01-01,2026-04-03,Not withdrawn',
      'Dan,Dune,2026-05-03,2026-04-03,',
      'Eve,Elm,24 months,2026-04-03,',
      'Fay,Fir,,2026-04-03,Do not contact',
    ],
    { agreement: { how }, columns: [name, company, date(3)] },
  );

  expect(result).toMatchObject({ datedCount: 3, refusedCount: 3 });
});

test('says who is in the list with a date although the file does not clearly say yes', async () => {
  const workspace = await openWorkspace();
  const columns = [name, company, date(2), answer(3)];
  const header = 'Name,Company,Agreed to ads on,How they agreed to ads';
  const { listId } = await importFile(
    workspace,
    [header, 'Ada,Acme,2026-04-03,Form', 'Bob,Birch,2026-04-03,Form'],
    { columns },
  );

  const result = await importFile(
    workspace,
    [header, 'Ada,Acme,2026-09-03,No', 'Bob,Birch,2026-09-03,Withdrawn'],
    { columns, listId, agreement: { how } },
  );

  expect(result).toMatchObject({ refusedCount: 0, keptDateCount: 2, updatedCount: 0 });
  expect(await readLeads(workspace, listId)).toMatchObject([
    { 'Agreed to ads on': '2026-04-03' },
    { 'Agreed to ads on': '2026-04-03' },
  ]);
});

test('a date of withdrawal is never suggested, and asks when somebody chooses it', async () => {
  const workspace = await openWorkspace();
  const day = (header: string) => [
    `Name,Company,${header}`,
    ...['Ada,Acme', 'Bob,Birch', 'Cleo,Cedar'].map((person) => `${person},2026-04-03`),
  ];

  for (const header of ['Ads consent withdrawn on', 'تاريخ سحب الموافقة على الإعلانات']) {
    const { columns } = await workspace.read(
      importCheckSchema,
      'POST',
      '/imports/check',
      createImportForm(day(header).join('\n')),
    );
    expect(columns[2]?.target).toEqual({ kind: 'new', name: header });
    expect(await send(workspace, day(header), { columns: [name, company, date(2)] })).toEqual(
      refused('Choose what they agreed to.'),
    );
  }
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
  expect(await open(dated, { order: 'day_first', how: 'Not accepted' })).toEqual(
    refused('This reads like a no, because of "Not". Say it in other words.'),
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

test('only emails keeps nothing about it of a row with too many or too few values', async () => {
  const workspace = await openWorkspace();
  const sent = await send(
    workspace,
    [
      'Name,Company,Consent date,Consent source,Notes',
      'Ada,Acme, Inc,2026-04-03,Newsletter form,hello',
      'Bob,2026-04-04,Newsletter form,hello',
      '"Cleo,Cedar",2026-04-05',
      'Dan,Dune,2026-04-06,Newsletter form,hello',
    ],
    {
      columns: [name, company, ordinary(4, 'Notes')],
      agreement: { purpose: 'emails' },
    },
  );
  const { id } = createdSchema.parse(sent.body);

  const { rows } = await workspace.read(leftOutRowsSchema, 'GET', `/imports/${id}/left-out`);
  const result = await workspace.read(importResultSchema, 'GET', `/imports/${id}`);

  expect(rows.map((row) => row.at(-1))).toEqual([
    'It has 6 values, but the header has 5.',
    'It has 4 values, but the header has 5.',
    'It has 2 values, but the header has 5.',
  ]);
  const kept = JSON.stringify([rows, result.rejections]);
  expect(kept).toContain('hello');
  expect(kept).not.toContain('2026-04');
  expect(kept).not.toContain('Newsletter');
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
    ...{ importedCount: 1, rejectedCount: 0, datedCount: 1, unreadDateCount: 0, updatedCount: 2 },
  });
  const agreed = { 'Newsletter opt-in date': '2026-04-03', 'How they agreed to ads': how };
  expect(await readLeads(workspace, listId)).toEqual([
    { Name: 'Ada', Company: 'Acme', ...agreed },
    { Name: 'Bob', Company: 'Birch', ...agreed },
    { Name: 'Cleo', Company: 'Cedar', ...agreed },
  ]);
});
