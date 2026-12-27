import { randomUUID } from 'node:crypto';
import { createDatabase, migrateDatabase } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { createdSchema, leadPageSchema, listHeadSchema, listPageSchema } from '@swift-wing/shared';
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

const columns = JSON.stringify([
  { index: 0, target: { kind: 'field', field: 'name' } },
  { index: 1, target: { kind: 'field', field: 'company' } },
]);

async function countLists(token: string) {
  return listPageSchema.parse(await (await get(token, '/lists')).json()).totalCount;
}

describe('refused files', () => {
  test.each([
    ['empty', '', 422, 'The file is empty.'],
    ['without rows', 'Name,Company\n', 422, 'The file has a header but no rows below it.'],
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
  ])('creates no list from a file that is %s', async (_name, content, status, error) => {
    const token = createOrganization();
    for (const path of ['/imports/check', '/imports']) {
      const form = createForm(content, { requestId: randomUUID(), name: 'Leads', columns });
      const response = await post(token, path, form);

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ error });
    }
    expect(await countLists(token)).toBe(0);
  });
});

test('needs a file, sent as form data', async () => {
  const form = new FormData();
  form.set('file', 'text');
  expect((await post(createOrganization(), '/imports/check', form)).status).toBe(400);
  for (const path of ['/imports/check', '/imports']) {
    expect((await post(createOrganization(), path, { file: null })).status).toBe(415);
  }
});

test('imports while nothing works in the background, and only with a session and an organization', async () => {
  const token = createOrganization();
  const file = 'Name,Company\nAda,Acme\nBob,Birch\n';
  const send = (from: string) =>
    post(from, '/imports', createForm(file, { requestId: randomUUID(), name: 'Leads', columns }));

  expect((await fetch(`${address}/lists`)).status).toBe(401);
  expect((await send('not-a-token')).status).toBe(401);
  expect((await get(createToken(), '/lists')).status).toBe(403);
  expect((await post(token, '/imports/check', createForm(file))).status).toBe(200);
  expect((await send(token)).status).toBe(201);
  expect(await (await get(token, '/lists')).json()).toMatchObject({
    totalCount: 1,
    lists: [{ name: 'Leads', leadCount: 2 }],
  });
});

test('serves the leads of a list to its organization only', async () => {
  const token = createOrganization();
  const request = { requestId: randomUUID(), name: '  Prospects ' };
  const { id } = createdSchema.parse(await (await post(token, '/lists', request)).json());

  expect(listHeadSchema.parse(await (await get(token, `/lists/${id}`)).json())).toMatchObject({
    id,
    name: 'Prospects',
    leadCount: 0,
  });
  expect(leadPageSchema.parse(await (await get(token, `/lists/${id}/rows`)).json())).toEqual({
    leads: [],
    matchCount: 0,
  });
  for (const hidden of [`/lists/${id}`, `/lists/${id}/rows`, '/lists/not-an-id']) {
    const answer = await get(createOrganization(), hidden);
    expect(answer.status).toBe(404);
    expect(await answer.json()).toEqual({ error: 'This list does not exist.' });
  }
});
