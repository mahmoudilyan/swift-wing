import { randomUUID } from 'node:crypto';
import {
  deletedLeadsSchema,
  editedLeadSchema,
  leadDetailSchema,
  leadPageSchema,
  listHeadSchema,
  liveLeadsSchema,
} from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openAreaServer } from '../../tests/open-area-server.ts';

const { createEnrichedList, createWorkspace, send, server } = await openAreaServer();

test('describes a list for the page', async () => {
  const list = await createEnrichedList();

  const response = await list.send('GET', list.url);

  const head = listHeadSchema.parse(response.body);
  expect(head).toMatchObject({
    name: 'Clinic owners, Zürich',
    leadCount: 3,
    runBar: null,
    isEnrichmentAvailable: true,
    usage: { spentMicros: 0, allowanceMicros: null },
  });
  expect(head.columns.map(({ name, output }) => [name, output])).toEqual([
    ['Name', null],
    ['Company', null],
    ['Work email', 'work_email'],
  ]);
  expect(response.headers['cache-control']).toBe('no-store');
});

test('answers pages with a filter, a sort and a search', async () => {
  const list = await createEnrichedList();
  const read = async (query: string) => {
    const { body } = await list.send('GET', `${list.url}/rows?${query}`);
    const { leads, matchCount } = leadPageSchema.parse(body);
    return [matchCount, ...leads.map(({ number }) => number)];
  };

  expect(await read('')).toEqual([3, 1, 2, 3]);
  expect(await read('sort=1.asc')).toEqual([3, 1, 3, 2]);
  expect(await read('q=hopper')).toEqual([1, 2]);
  expect(await read('filter=1.contains.a&filter=2.equals.engines')).toEqual([1, 1]);
  expect(await read('offset=1&limit=1')).toEqual([3, 2]);
});

test.each(['limit=201', 'offset=-1', 'filter=1.guess.a', 'sort=1.up'])(
  'refuses the page %s',
  async (query) => {
    const list = await createEnrichedList();
    expect((await list.send('GET', `${list.url}/rows?${query}`)).status).toBe(400);
  },
);

test('answers what is on the screen, and nothing from other lists', async () => {
  const list = await createEnrichedList();
  const other = await createEnrichedList();
  const [mine = ''] = list.rowIds;
  const [theirs = ''] = other.rowIds;

  const { body } = await list.send('GET', `${list.url}/live?rows=${mine},${theirs}`);
  const live = liveLeadsSchema.parse(body);

  expect(live.leads.map(({ id }) => id)).toEqual([mine]);
  expect(live.leadCount).toBe(3);
  const tooMany = Array.from({ length: 81 }, () => randomUUID()).join(',');
  expect((await list.send('GET', `${list.url}/live?rows=${tooMany}`)).status).toBe(400);
});

test('saves an edit, and clears a cell with an empty value', async () => {
  const list = await createEnrichedList();
  const cell = `${list.rowUrl(0)}/cells/${list.columnId}`;

  const edited = editedLeadSchema.parse(
    (await list.send('PATCH', cell, { value: 'ada@example.com' })).body,
  );
  const cleared = editedLeadSchema.parse((await list.send('PATCH', cell, { value: '' })).body);

  expect(edited.lead).toMatchObject({
    values: { '3': 'ada@example.com' },
    cells: { '3': { status: 'found', isTyped: true } },
  });
  expect(cleared.lead.values).not.toHaveProperty('3');
  const { lookups } = leadDetailSchema.parse((await list.send('GET', list.rowUrl(0))).body);
  expect(lookups).toMatchObject([{ columnId: list.columnId, value: null, costMicros: null }]);
});

test('refuses edits of cells that are not in this list', async () => {
  const list = await createEnrichedList();
  const other = await createEnrichedList();
  const [theirs = ''] = other.rowIds;

  const edit = (path: string, value: string | null = 'x') => list.send('PATCH', path, { value });
  expect((await edit(`${list.url}/rows/${theirs}/cells/${list.columnId}`)).status).toBe(404);
  expect((await edit(`${list.rowUrl(0)}/cells/${other.columnId}`)).status).toBe(404);
  expect((await edit(`${list.rowUrl(0)}/cells/not-an-id`)).status).toBe(404);
  expect((await edit(`${list.rowUrl(0)}/cells/${list.columnId}`, 'x'.repeat(5001))).status).toBe(
    400,
  );
});

test('deletes and exports a selection', async () => {
  const list = await createEnrichedList();
  const [first] = list.rowIds;

  const deleted = await list.send('POST', `${list.url}/rows/delete`, {
    selection: { kind: 'rows', rowIds: [first] },
  });
  const exported = await list.send('POST', `${list.url}/export`, { selection: { kind: 'all' } });

  expect(deletedLeadsSchema.parse(deleted.body)).toEqual({ deletedCount: 1 });
  expect(exported.headers['content-type']).toBe('text/csv; charset=utf-8');
  expect(exported.headers['content-disposition']).toContain('clinic-owners-zurich-sample-data.csv');
  expect(exported.text).toBe(
    '\uFEFFName,Company,Work email\r\nGrace Hopper,"Compilers, Inc.",\r\nAlan Turing,\'=1+1,\r\n',
  );
});

test('refuses a selection that is too large with words about leads', async () => {
  const list = await createEnrichedList();
  const response = await server.inject({
    method: 'POST',
    url: `${list.url}/rows/delete`,
    headers: { 'x-workspace': list.workspaceId, 'content-type': 'application/json' },
    payload: ' '.repeat(3 * 1024 * 1024 + 1),
  });

  expect(response.statusCode).toBe(413);
  expect(response.json()).toEqual({ error: 'The request is too large. Choose fewer leads.' });
});

test('hides a list from everyone else', async () => {
  const list = await createEnrichedList();
  const stranger = await createWorkspace();
  const selection = { selection: { kind: 'all' } };

  const responses = await Promise.all([
    send(stranger, 'GET', list.url),
    send(stranger, 'GET', `${list.url}/rows`),
    send(stranger, 'GET', `${list.url}/live`),
    send(stranger, 'GET', list.rowUrl(0)),
    send(stranger, 'PATCH', `${list.rowUrl(0)}/cells/${list.columnId}`, { value: 'x' }),
    send(stranger, 'POST', `${list.url}/rows/delete`, selection),
    send(stranger, 'POST', `${list.url}/export`, selection),
    send(stranger, 'GET', '/lists/not-an-id'),
  ]);

  expect(responses.map(({ status }) => status)).toEqual(responses.map(() => 404));
});
