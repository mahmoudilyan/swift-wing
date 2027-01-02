import { randomUUID } from 'node:crypto';
import { forgetLeftOutRows, listColumns, listLeads, listLiveColumns } from '@swift-wing/database';
import {
  createdSchema,
  emptyLeadView,
  importCheckSchema,
  importResultSchema,
  leftOutRowsSchema,
} from '@swift-wing/shared';
import type { ImportColumn } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createImportForm, openListApi, titleRules } from '../../tests/open-list-api.ts';
import type { TestWorkspace } from '../../tests/open-list-api.ts';
import { writeCsv } from '../leads/write-csv.ts';

const { database, signals, openWorkspace } = await openListApi();

const file = [
  'First name,Last name,Employer,Website,Partner_note',
  'Ada,Example,Acme GmbH,https://www.acme.example/about, keep me ',
  'Bob,,n/a,beta.example,',
  'Cleo,Sample',
  ',,Acme,,',
  'Dan,Sample,,,',
  'Eve,Sample,Acme,not a website,',
  'ada,example,ACME,acme.example,',
  '',
].join('\n');
const columns: ImportColumn[] = [
  { index: 0, target: { kind: 'name_part', part: 'first' } },
  { index: 1, target: { kind: 'name_part', part: 'last' } },
  { index: 2, target: { kind: 'field', field: 'company' } },
  { index: 3, target: { kind: 'field', field: 'company_domain' } },
  { index: 4, target: { kind: 'new', name: 'Partner note' } },
];

async function importFile(
  workspace: TestWorkspace,
  content = file,
  changes: Parameters<typeof createImportForm>[1] = {},
) {
  const fields = { requestId: randomUUID(), columns, name: 'Referrals', ...changes };
  const form = createImportForm(content, fields);
  const { id } = await workspace.read(createdSchema, 'POST', '/imports', form);
  return workspace.read(importResultSchema, 'GET', `/imports/${id}`).then((result) => ({
    id,
    ...result,
  }));
}

async function readRows({ workspaceId }: TestWorkspace, sheetId: string) {
  const list = { workspaceId, sheetId, view: emptyLeadView };
  const [columnsOfList, page] = await Promise.all([
    listLiveColumns(database, sheetId),
    listLeads(database, { ...list, offset: 0, limit: 100 }),
  ]);
  return page?.leads.map(({ values }) =>
    columnsOfList.map(({ key, name }) => [name, values[key] ?? '']),
  );
}

test('checks a file and guesses where its columns go, without saving anything', async () => {
  const workspace = await openWorkspace();

  const check = await workspace.read(
    importCheckSchema,
    'POST',
    '/imports/check',
    createImportForm(file),
  );

  expect(check.rowCount).toBe(7);
  expect(check.columns.map(({ header, example, target }) => [header, example, target])).toEqual([
    ['First name', 'Ada', { kind: 'name_part', part: 'first' }],
    ['Last name', 'Example', { kind: 'name_part', part: 'last' }],
    ['Employer', 'Acme GmbH', { kind: 'field', field: 'company' }],
    ['Website', 'https://www.acme.example/about', { kind: 'field', field: 'company_domain' }],
    ['Partner_note', ' keep me ', { kind: 'new', name: 'Partner note' }],
  ]);
  expect(await workspace.send('GET', '/lists')).toMatchObject({ body: { totalCount: 0 } });
});

test('imports clean leads and says why each other row was left out', async () => {
  const workspace = await openWorkspace();
  signals.length = 0;

  const result = await importFile(workspace);

  expect(result).toMatchObject({
    listName: 'Referrals',
    fileName: 'partner-referrals.csv',
    importedCount: 2,
    rejectedCount: 5,
    canDownload: true,
    rejections: [
      { lineNumber: 4, summary: 'Cleo Sample', reason: 'It has 2 values, but the header has 5.' },
      { lineNumber: 5, summary: 'Acme', reason: 'No name' },
      { lineNumber: 6, summary: 'Dan Sample', reason: 'No company and no website' },
      { lineNumber: 7, summary: 'Eve Sample, Acme', reason: 'Not a website address' },
      { lineNumber: 8, summary: 'ada example, ACME', reason: 'Same person as line 2' },
    ],
  });
  expect(signals).toEqual(['lead-index', 'automation-dispatcher']);
  expect(await readRows(workspace, result.listId)).toEqual([
    [
      ['Name', 'Ada Example'],
      ['Company', 'Acme GmbH'],
      ['Company domain', 'acme.example'],
      ['Partner note', ' keep me '],
    ],
    [
      ['Name', 'Bob'],
      ['Company', ''],
      ['Company domain', 'beta.example'],
      ['Partner note', ''],
    ],
  ]);
});

test('hands out the left-out rows as they were, until they are forgotten', async () => {
  const workspace = await openWorkspace();
  const { id, listId } = await importFile(workspace);
  const path = `/imports/${id}/left-out`;

  const leftOut = await workspace.read(leftOutRowsSchema, 'GET', path);

  expect(leftOut.fileName).toBe('partner-referrals-left-out.csv');
  expect(leftOut.columns.at(-1)).toBe('Why it was left out');
  expect(leftOut.rows[0]).toEqual([
    'Cleo',
    'Sample',
    '',
    '',
    '',
    'It has 2 values, but the header has 5.',
  ]);
  expect(leftOut.rows.every((row) => row.length === leftOut.columns.length)).toBe(true);
  const again = [leftOut.columns, ...leftOut.rows].map((row) => row.join(',')).join('\n');
  const check = await workspace.read(
    importCheckSchema,
    'POST',
    `/imports/check?listId=${listId}`,
    createImportForm(again),
  );
  expect(check.columns.at(-1)?.target).toBeNull();

  await forgetLeftOutRows(database, { before: new Date(Date.now() + 60_000) });

  expect(await workspace.send('GET', path)).toEqual({
    status: 410,
    body: { error: 'These rows can no longer be downloaded.' },
  });
  expect(await workspace.read(importResultSchema, 'GET', `/imports/${id}`)).toMatchObject({
    canDownload: false,
    rejectedCount: 5,
  });
});

test('keeps rows that are longer than the header whole', async () => {
  const workspace = await openWorkspace();
  const { id } = await importFile(workspace, 'Name,Company\nAda,Acme,more', {
    columns: [
      { index: 0, target: { kind: 'field', field: 'name' } },
      { index: 1, target: { kind: 'field', field: 'company' } },
    ],
  });

  expect(await workspace.read(leftOutRowsSchema, 'GET', `/imports/${id}/left-out`)).toMatchObject({
    columns: ['Name', 'Company', '', 'Why it was left out'],
    rows: [['Ada', 'Acme', 'more', 'It has 3 values, but the header has 2.']],
  });
});

test('imports once however often the request is sent', async () => {
  const workspace = await openWorkspace();
  const requestId = randomUUID();

  const results = await Promise.all(
    [requestId, requestId.toUpperCase(), requestId].map((id) =>
      importFile(workspace, file, { requestId: id }),
    ),
  );

  expect(new Set(results.map(({ id }) => id)).size).toBe(1);
  expect(await workspace.send('GET', '/lists')).toMatchObject({ body: { totalCount: 1 } });
  const form = createImportForm(file, { requestId, columns, name: 'Referrals' });
  expect(await (await openWorkspace()).send('POST', '/imports', form)).toEqual({
    status: 400,
    body: { error: 'The request is not valid.' },
  });
});

test('adds to an existing list once, and leaves out who is in it', async () => {
  const workspace = await openWorkspace();
  const { listId } = await importFile(workspace);
  const [, company] = await listColumns(database, listId);
  const fields = {
    requestId: randomUUID(),
    listId,
    columns: [
      { index: 0, target: { kind: 'field', field: 'name' } },
      { index: 1, target: { kind: 'column', columnId: company?.id } },
      { index: 2, target: { kind: 'new', name: 'Source' } },
    ],
  };
  const more = 'Name,Firm,Source\nAda Example,Acme,Fair\nFay Sample, Delta ,Fair';
  const send = (changes: object = {}) =>
    workspace.send('POST', '/imports', createImportForm(more, { ...fields, ...changes }));

  const first = await send();
  const repeated = await send();

  expect(first.status).toBe(201);
  expect(repeated).toEqual(first);
  const { id } = createdSchema.parse(first.body);
  expect(await workspace.read(importResultSchema, 'GET', `/imports/${id}`)).toMatchObject({
    listId,
    importedCount: 1,
    rejections: [{ lineNumber: 2, reason: 'Already in this list' }],
  });
  expect((await readRows(workspace, listId))?.at(-1)).toEqual([
    ['Name', 'Fay Sample'],
    ['Company', 'Delta'],
    ['Company domain', ''],
    ['Partner note', ''],
    ['Source', 'Fair'],
  ]);
  expect(await send({ requestId: randomUUID() })).toEqual({
    status: 400,
    body: { error: 'The list changed after the check. Choose the file again.' },
  });
});

test('refuses columns that the file or the rules do not allow', async () => {
  const workspace = await openWorkspace();
  const name = { index: 0, target: { kind: 'field', field: 'name' } };
  const send = (chosen: readonly object[], changes: object = {}) =>
    workspace.send(
      'POST',
      '/imports',
      createImportForm(file, {
        requestId: randomUUID(),
        name: 'Leads',
        columns: chosen,
        ...changes,
      }),
    );
  const invalid = { status: 400, body: { error: 'The request is not valid.' } };

  expect(await send([name])).toEqual(invalid);
  expect(await send([name, { ...columns[2], index: 0 }])).toEqual(invalid);
  expect(await send(columns, { name: ' ' })).toEqual(invalid);
  expect(await send(columns, { listId: randomUUID() })).toEqual(invalid);
  expect(await send(columns, { requestId: 'one' })).toEqual(invalid);
  expect(await send([...columns, { index: 9, target: { kind: 'new', name: 'More' } }])).toEqual({
    status: 400,
    body: { error: 'The file changed after the check. Choose it again.' },
  });
  expect(await workspace.send('POST', '/imports/check', createImportForm(''))).toMatchObject({
    status: 422,
  });
  expect(await workspace.send('GET', '/lists')).toMatchObject({ body: { totalCount: 0 } });
});

test('refuses lists that keep themselves up to date or belong to others', async () => {
  const workspace = await openWorkspace();
  const { id, listId } = await importFile(workspace);
  const live = await workspace.read(createdSchema, 'POST', '/lists', {
    source: 'leads',
    requestId: randomUUID(),
    name: 'CEOs',
    rules: titleRules('CEO'),
    isLive: true,
  });
  const stranger = await openWorkspace();
  const refused = {
    status: 409,
    body: {
      error: 'This list keeps itself up to date. Add leads to the lists it is made from.',
      code: 'live_list',
    },
  };
  const missing = { status: 404, body: { error: 'This list does not exist.' } };
  const check = (from: TestWorkspace, to: string) =>
    from.send('POST', `/imports/check?listId=${to}`, createImportForm(file));
  const send = (from: TestWorkspace, to: string) => {
    const fields = { requestId: randomUUID(), listId: to, columns };
    return from.send('POST', '/imports', createImportForm(file, fields));
  };

  expect(await check(workspace, live.id)).toEqual(refused);
  expect(await send(workspace, live.id)).toEqual(refused);
  expect(await check(stranger, listId)).toEqual(missing);
  expect(await check(workspace, 'one')).toEqual(missing);
  expect(await send(stranger, listId)).toEqual(missing);
  expect(await stranger.send('GET', `/imports/${id}`)).toEqual(missing);
  expect(await stranger.send('GET', `/imports/${id}/left-out`)).toEqual(missing);
  expect(await stranger.send('GET', '/imports/one')).toEqual(missing);
});

test('the agreement to ads stays after an export and a new import', async () => {
  const workspace = await openWorkspace();
  const original = [
    'Name,Company,Agreed to ads on,How they agreed to ads',
    'Ada,Acme,2026-04-03,"Tick box in our plugin, with a link"',
    'Bob,Birch,,',
    'Cleo,Cedar,2026-04-04,@shop form on Instagram',
    'Dan,Dune,2026-04-05,- Tick box',
    'Eve,Elm,2026-04-06,=ok',
    'Fay,Fir,2026-04-07,+ tick',
    "Gus,Gum,2026-04-08,'Yes' ticked at checkout",
  ].join('\n');
  const importAsGuessed = async (content: string, name: string) => {
    const check = await workspace.read(
      importCheckSchema,
      'POST',
      '/imports/check',
      createImportForm(content),
    );
    const guessed = check.columns.map(({ index, target }) => ({ index, target }));
    expect(guessed.slice(2)).toEqual([
      { index: 2, target: { kind: 'field', field: 'agreed_to_ads_on' } },
      { index: 3, target: { kind: 'field', field: 'ads_agreement' } },
    ]);
    return (await importFile(workspace, content, { columns: guessed, name })).listId;
  };

  const firstId = await importAsGuessed(original, 'First');
  const list = { workspaceId: workspace.workspaceId, sheetId: firstId, view: emptyLeadView };
  const page = await listLeads(database, { ...list, offset: 0, limit: 100 });
  const batches = (async function* () {
    yield await Promise.resolve(page?.leads ?? []);
  })();
  const parts = [];
  for await (const part of writeCsv(await listLiveColumns(database, firstId), batches)) {
    parts.push(part);
  }
  const secondId = await importAsGuessed(parts.join(''), 'Second');

  const rows = await readRows(workspace, secondId);
  expect(rows).toEqual(await readRows(workspace, firstId));
  expect(rows?.[0]).toEqual([
    ['Name', 'Ada'],
    ['Company', 'Acme'],
    ['Agreed to ads on', '2026-04-03'],
    ['How they agreed to ads', 'Tick box in our plugin, with a link'],
  ]);
});
