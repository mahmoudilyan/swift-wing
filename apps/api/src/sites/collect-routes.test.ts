import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { openSitesApi } from '../../tests/open-sites-api.ts';

const { collect, database, openSite, server, world } = await openSitesApi();

type StoredEvent = { kind: string; path: string | null; email: string | null };

async function listEvents(siteId: string) {
  const { rows } = await database.$client.query<StoredEvent>(
    'select kind, path, email from site_events where site_id = $1 order by occurred_at, path',
    [siteId],
  );
  return rows;
}

const view = (path = '/pricing') => ({
  ...{ id: randomUUID(), kind: 'page', path, title: 'Pricing', referrer: '' },
  at: world.at.toISOString(),
});
const form = (email = 'sara@acme.example', path = '/contact') => ({
  ...{ id: randomUUID(), kind: 'form', path, email },
});
const write = (key: string, ...events: object[]) => ({ key, visitor: randomUUID(), events });
const pricing = { kind: 'page', path: '/pricing', email: null };

test('stores a page view from the site once', async () => {
  const { id, publicKey, read } = await openSite();
  const message = write(publicKey, view());

  const answers = [await collect(message), await collect(message)];

  expect(answers.map(({ statusCode, body }) => [statusCode, body])).toEqual([
    [204, ''],
    [204, ''],
  ]);
  expect(await listEvents(id)).toEqual([pricing]);
  expect(await read()).toMatchObject({
    firstVisitAt: world.at.toISOString(),
    lastVisitAt: world.at.toISOString(),
    recentVisits: 1,
  });
});

test.each([
  { origin: 'https://evil.example' },
  { origin: 'https://notshop.example' },
  { origin: 'https://shop.example.evil.example' },
  { origin: 'null' },
  { origin: 'file://shop.example' },
  { 'user-agent': '' },
  { 'user-agent': 'curl/8.7.1' },
  { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' },
])('stores nothing with the headers %j', async (headers: Record<string, string>) => {
  const { id, publicKey, read } = await openSite();

  expect((await collect(write(publicKey, view()), headers)).statusCode).toBe(204);

  expect(await listEvents(id)).toEqual([]);
  expect((await read()).lastVisitAt).toBeNull();
});

test('stores nothing without an origin', async () => {
  const { id, publicKey } = await openSite();
  const answer = await server.inject({
    method: 'POST',
    url: '/collect',
    headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) Chrome/143.0.0.0 Safari/537.36' },
    payload: write(publicKey, view()),
  });
  expect(answer.statusCode).toBe(204);
  expect(await listEvents(id)).toEqual([]);
});

test('answers 204 to everything that is not a visit', async () => {
  const { id, publicKey } = await openSite();
  const messages = [
    '',
    'null',
    '{"key":',
    '[]',
    write(`sw_${'a'.repeat(24)}`, view()),
    write(publicKey, { ...view(), password: 'secret' }),
    write(publicKey, { ...view(), title: 'x'.repeat(20_000) }),
    { ...write(publicKey, view()), visitor: 'somebody' },
    `{"__proto__":{"key":"${publicKey}"}}`,
  ];
  for (const message of messages) {
    expect((await collect(message)).statusCode).toBe(204);
  }
  expect((await collect('--x--', { 'content-type': 'multipart/form-data' })).statusCode).toBe(204);
  expect(await listEvents(id)).toEqual([]);
});

test('says where the code was copied to', async () => {
  const { publicKey, read } = await openSite();
  await collect(write(publicKey, view()), { origin: 'https://copy.example' });
  await collect(write(publicKey, view()), { origin: 'https://www.copy.example' });

  expect((await read()).otherHosts).toEqual([
    { host: 'copy.example', count: 2, lastSeenAt: world.at.toISOString() },
  ]);
});

test('reads sent forms only where a person turned it on', async () => {
  const { id, publicKey, send } = await openSite();
  await collect(write(publicKey, view(), form()));
  expect(await listEvents(id)).toEqual([pricing]);

  await send('PATCH', `/sites/${id}`, { readsForms: true });
  await collect(write(publicKey, form()));
  expect(await listEvents(id)).toContainEqual({
    ...{ kind: 'form', path: '/contact', email: 'sara@acme.example' },
  });
});

test('never stores private pages or the pages of the owner, whatever the script sends', async () => {
  const { id, publicKey } = await openSite('shop.example', {
    readsForms: true,
    quietPaths: ['/careers'],
  });
  const paths = [
    '/checkout/pay',
    '/ar/cart',
    '/my-account',
    '/wp-admin',
    '/careers',
    '/en/Careers/7',
  ];
  await collect(
    write(publicKey, ...paths.map((path) => view(path)), form('a@b.example', '/login')),
  );
  expect(await listEvents(id)).toEqual([]);

  await collect(write(publicKey, view('/careers-day')));
  expect(await listEvents(id)).toEqual([{ ...pricing, path: '/careers-day' }]);
});

test('leaves the office alone and keeps no address', async () => {
  const { id, publicKey } = await openSite('shop.example', {
    officeAddresses: ['81.2.69.142', '10.8.0.0/16', '2001:db8::/32'],
  });
  const send = (addresses: string) =>
    collect(write(publicKey, view()), { 'x-visitor-addresses': addresses });
  for (const addresses of [
    '81.2.69.142',
    '81.2.69.142:5123, 172.16.0.1',
    '::ffff:81.2.69.142',
    '10.8.7.1',
    '2001:db8::7',
  ]) {
    await send(addresses);
  }
  expect(await listEvents(id)).toEqual([]);

  world.log.length = 0;
  await send('203.0.113.77, unknown');
  expect(await listEvents(id)).toEqual([pricing]);
  const { rows } = await database.$client.query<{ row: string }>(
    `select to_jsonb(e)::text || to_jsonb(v)::text as row
     from site_events e join site_visitors v using (site_id, visitor_id) where site_id = $1`,
    [id],
  );
  expect(rows[0]?.row).not.toContain('203.0.113.77');
  expect(world.log).toEqual([]);
});

test('one address cannot use up what a website may send', async () => {
  const flood = async (nameAddress: (index: number) => string) => {
    const { id, publicKey } = await openSite();
    for (let index = 0; index < 20; index += 1) {
      const pages = Array.from({ length: 20 }, (_, page) => view(`/page-${String(page)}`));
      const headers = { 'x-visitor-addresses': nameAddress(index) };
      await collect(write(publicKey, ...pages), headers);
    }
    return { id, publicKey, stored: (await listEvents(id)).length };
  };

  const one = await flood((index) => `198.51.100.${String(index)}, 81.2.69.7, 10.0.0.1`);
  expect(one.stored).toBe(300);
  expect((await flood((index) => `2a02:db8:7:1::${String(index + 1)}`)).stored).toBe(300);
  expect((await flood((index) => `81.2.70.${String(index)}`)).stored).toBe(400);
  expect((await flood(() => '10.0.0.1')).stored).toBe(400);

  await collect(write(one.publicKey, view('/other')), { 'x-visitor-addresses': '81.2.69.8' });
  expect(await listEvents(one.id)).toHaveLength(301);
  world.at = new Date(world.at.getTime() + 60_000);
  await collect(write(one.publicKey, view('/later')), { 'x-visitor-addresses': '81.2.69.7' });
  expect(await listEvents(one.id)).toHaveLength(302);
});

test('says nothing about a broken database and logs no visitor', async () => {
  const { publicKey } = await openSite();
  await database.$client.query('alter table site_events rename to site_events_away');
  world.log.length = 0;
  try {
    const answer = await collect(write(publicKey, view('/secret-page')));
    expect([answer.statusCode, answer.body]).toEqual([204, '']);
  } finally {
    await database.$client.query('alter table site_events_away rename to site_events');
  }
  expect(world.log.join('')).toContain('A website visit was not stored');
  expect(world.log.join('')).not.toContain('secret-page');
});

test('gives the script its settings and nothing else', async () => {
  const { id, publicKey, send } = await openSite('shop.example', {
    ...{ consent: 'wait', quietPaths: ['/careers'], officeAddresses: ['81.2.69.142'] },
  });
  const ask = (key: string) => server.inject({ method: 'GET', url: `/site-scripts/${key}` });

  expect((await ask(publicKey)).json()).toEqual({
    consent: 'wait',
    readsForms: false,
    quietPaths: ['/careers'],
  });
  expect((await ask('sw_unknown')).statusCode).toBe(404);
  await send('DELETE', `/sites/${id}`);
  expect((await ask(publicKey)).statusCode).toBe(404);
  await collect(write(publicKey, view()));
  expect(await listEvents(id)).toEqual([]);
});
