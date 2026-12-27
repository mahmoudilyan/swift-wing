import { randomUUID } from 'node:crypto';
import { createDatabase, migrateDatabase } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import {
  createdSheetSchema,
  importPageSchema,
  importPreviewSchema,
  sheetListSchema,
  sheetPageSchema,
} from '@swift-wing/shared';
import { afterAll, describe, expect, test } from 'vitest';
import { offlineTemporal } from '../../tests/offline-temporal.ts';
import { clerk, createToken } from '../../tests/session-tokens.ts';
import { buildServer } from '../build-server.ts';

const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
const server = buildServer({
  clerk,
  database,
  findOrganizationName: (organizationId) => Promise.resolve(organizationId),
  monthlyAllowanceMicros: 10_000_000,
  temporal: offlineTemporal,
});
const address = await server.listen({ host: '127.0.0.1', port: 0 });

afterAll(async () => {
  await server.close();
  await close();
});

let organizationCount = 0;

function createOrganization() {
  organizationCount += 1;
  return createToken({ organizationId: `org_${organizationCount}` });
}

function get(token: string, path: string) {
  return fetch(`${address}${path}`, { headers: { authorization: `Bearer ${token}` } });
}

function post(token: string, path: string, body: FormData | object) {
  const isForm = body instanceof FormData;
  return fetch(`${address}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      ...(isForm ? {} : { 'content-type': 'application/json' }),
    },
    body: isForm ? body : JSON.stringify(body),
  });
}

function createForm(
  content: string | Uint8Array<ArrayBuffer>,
  fields: Record<string, string> = {},
) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value);
  }
  form.set('file', new File([content], 'leads.csv', { type: 'text/csv' }));
  return form;
}

function choose(...columns: [index: number, name: string][]) {
  return JSON.stringify(columns.map(([index, name]) => ({ index, name })));
}

async function listNames(token: string) {
  const sheets = sheetListSchema.parse(await (await get(token, '/sheets')).json());
  return sheets.map(({ name }) => name);
}

const leads = [
  'Name,Company,Notes',
  ...Array.from({ length: 11 }, (_, index) => `Lead ${index + 1},Alder,Private`),
  '',
  'Too short',
  'One,too,many,values',
].join('\r\n');

test('creates an empty table', async () => {
  const token = createOrganization();
  const response = await post(token, '/sheets', { name: '  Prospects ' });
  const { id } = createdSheetSchema.parse(await response.json());

  expect(response.status).toBe(201);
  expect(await listNames(token)).toEqual(['Prospects']);
  expect(sheetPageSchema.parse(await (await get(token, `/sheets/${id}`)).json())).toEqual({
    id,
    name: 'Prospects',
    columns: [],
    rows: [],
    rowCount: 0,
  });
});

test('previews the first 10 rows and counts the whole file without saving it', async () => {
  const token = createOrganization();
  const response = await post(token, '/sheets/imports/preview', createForm(leads));
  const preview = importPreviewSchema.parse(await response.json());

  expect(preview).toMatchObject({
    columns: ['Name', 'Company', 'Notes'],
    importableCount: 11,
    rejectedCount: 2,
  });
  expect(preview.rows.map(({ lineNumber }) => lineNumber)).toEqual([
    2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
  ]);
  expect(await listNames(token)).toEqual([]);
});

test('imports chosen columns and explains every rejected row', async () => {
  const token = createOrganization();
  const response = await post(
    token,
    '/sheets/imports',
    createForm(leads, { name: 'Spring leads', columns: choose([1, 'Employer'], [0, 'Name']) }),
  );
  const { id } = createdSheetSchema.parse(await response.json());
  const sheet = sheetPageSchema.parse(await (await get(token, `/sheets/${id}`)).json());

  expect(response.status).toBe(201);
  expect(sheet.columns.map(({ name }) => name)).toEqual(['Name', 'Employer']);
  expect(sheet.rowCount).toBe(11);
  expect(sheet.rows[0]?.values).toEqual({ 1: 'Lead 1', 2: 'Alder' });
  expect(importPageSchema.parse(await (await get(token, `/sheets/${id}/import`)).json())).toEqual({
    sheetName: 'Spring leads',
    fileName: 'leads.csv',
    importedCount: 11,
    rejectedCount: 2,
    rejections: [
      { lineNumber: 14, reason: 'It has 1 value, but the header has 3.' },
      { lineNumber: 15, reason: 'It has 4 values, but the header has 3.' },
    ],
  });
});

test('creates a table without rows when every row is rejected', async () => {
  const token = createOrganization();
  const response = await post(
    token,
    '/sheets/imports',
    createForm('a,b\n1\n2\n', { name: 'Broken', columns: choose([0, 'a']) }),
  );
  const { id } = createdSheetSchema.parse(await response.json());

  expect(await (await get(token, `/sheets/${id}/import`)).json()).toMatchObject({
    importedCount: 0,
    rejectedCount: 2,
  });
});

describe('refused files', () => {
  test.each([
    ['empty', '', 422, 'The file is empty.'],
    ['without rows', 'a,b\n', 422, 'The file has a header but no rows below it.'],
    [
      'unreadable',
      new Uint8Array([0xff, 0xfe, 0x61, 0x00]),
      422,
      'The file is not saved as UTF-8 text. In Excel, choose "CSV UTF-8" when saving.',
    ],
    [
      'larger than 25 MB',
      new Uint8Array(25 * 1024 * 1024 + 1).fill(0x61),
      413,
      'The file is larger than 25 MB. Split it into smaller files.',
    ],
  ])('creates no table from a file that is %s', async (_name, content, status, error) => {
    const token = createOrganization();
    for (const path of ['/sheets/imports/preview', '/sheets/imports']) {
      const form = createForm(content, { name: 'Leads', columns: choose([0, 'a']) });
      const response = await post(token, path, form);

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
    }
    expect(await listNames(token)).toEqual([]);
  });
});

describe('refused choices', () => {
  test.each([
    ['a blank table name', { name: ' ', columns: choose([0, 'a']) }],
    ['no columns', { name: 'Leads', columns: '[]' }],
    ['columns that are not JSON', { name: 'Leads', columns: 'a' }],
    ['an unnamed column', { name: 'Leads', columns: choose([0, ' ']) }],
    ['repeated names', { name: 'Leads', columns: choose([0, 'a'], [1, 'A ']) }],
    ['a repeated column', { name: 'Leads', columns: choose([0, 'a'], [0, 'b']) }],
    ['a column that is not in the file', { name: 'Leads', columns: choose([2, 'c']) }],
  ])('creates no table with %s', async (_name, fields) => {
    const token = createOrganization();
    const response = await post(token, '/sheets/imports', createForm('a,b\n1,2\n', fields));

    expect(response.status).toBe(400);
    expect(await listNames(token)).toEqual([]);
  });

  test('needs a file', async () => {
    const form = new FormData();
    form.set('file', 'text');
    const response = await post(createOrganization(), '/sheets/imports/preview', form);

    expect(response.status).toBe(400);
  });
});

test('refuses a file that is not sent as form data', async () => {
  for (const path of ['/sheets/imports/preview', '/sheets/imports']) {
    const response = await post(createOrganization(), path, { file: null });

    expect(response.status).toBe(415);
  }
});

describe('access', () => {
  test('hides a table from other organizations', async () => {
    const response = await post(createOrganization(), '/sheets', { name: 'Private' });
    const { id } = createdSheetSchema.parse(await response.json());
    const stranger = createOrganization();

    expect(await listNames(stranger)).toEqual([]);
    for (const path of [`/sheets/${id}`, `/sheets/${id}/import`, '/sheets/not-an-id']) {
      const hidden = await get(stranger, path);
      expect(hidden.status).toBe(404);
      expect(await hidden.json()).toEqual({ error: 'This table does not exist.' });
    }
  });

  test('needs a session', async () => {
    for (const path of ['/sheets', '/sheets/imports', '/sheets/imports/preview']) {
      expect((await post('not-a-token', path, createForm(leads))).status).toBe(401);
    }
  });

  test('needs an organization', async () => {
    expect((await get(createToken(), '/sheets')).status).toBe(403);
  });
});

test('serves the routes of lists on the same terms, even while nothing works in the background', async () => {
  const token = createOrganization();
  const columns = JSON.stringify([
    { index: 0, target: { kind: 'field', field: 'name' } },
    { index: 1, target: { kind: 'field', field: 'company' } },
  ]);
  const fields = { requestId: randomUUID(), name: 'Leads', columns };

  expect((await fetch(`${address}/lists`)).status).toBe(401);
  expect((await get(createToken(), '/lists')).status).toBe(403);
  expect((await post(token, '/imports/check', createForm(leads))).status).toBe(200);
  expect((await post(token, '/imports', createForm(leads, fields))).status).toBe(201);
  expect(await (await get(token, '/lists')).json()).toMatchObject({
    totalCount: 1,
    lists: [{ name: 'Leads', leadCount: 11 }],
  });
});
