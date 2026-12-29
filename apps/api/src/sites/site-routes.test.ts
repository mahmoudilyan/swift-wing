import { installCheckSchema, maximumSites } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openSitesApi } from '../../tests/open-sites-api.ts';

const { openSite, openWorkspace, world } = await openSitesApi();

test('an admin adds, changes and removes a website', async () => {
  const { id, list, publicKey, send } = await openSite('https://www.Shop.example/en');
  expect(publicKey).toMatch(/^sw_[a-z0-9]{24}$/);

  const change = {
    consent: 'wait',
    readsForms: true,
    quietPaths: ['careers/', '/ar/careers', '/التوظيف'],
    officeAddresses: ['81.2.69.142', '10.0.0.0/8'],
  };
  expect((await send('PATCH', `/sites/${id}`, change)).statusCode).toBe(204);

  expect(await list()).toMatchObject({
    isAdmin: true,
    appUrl: 'https://app.example',
    sites: [
      { ...change, id, domain: 'shop.example', quietPaths: ['/careers', '/التوظيف'], signals: [] },
    ],
  });
  expect((await send('DELETE', `/sites/${id}`)).statusCode).toBe(204);
  expect((await list()).sites).toEqual([]);
  expect((await send('DELETE', `/sites/${id}`)).statusCode).toBe(404);
});

test('a member reads and checks, and changes nothing', async () => {
  const { id, send } = await openSite();
  const statuses = [
    await send('GET', '/sites', undefined, 'member'),
    await send('POST', `/sites/${id}/check`, undefined, 'member'),
    await send('POST', '/sites', { domain: 'other.example' }, 'member'),
    await send('PATCH', `/sites/${id}`, { readsForms: true }, 'member'),
    await send('DELETE', `/sites/${id}`, undefined, 'member'),
  ].map(({ statusCode }) => statusCode);
  expect(statuses).toEqual([200, 200, 403, 403, 403]);
});

test('a domain is there once, and a workspace has a limit', async () => {
  const { send } = await openSite();
  const again = await send('POST', '/sites', { domain: 'www.shop.example' });
  expect([again.statusCode, again.json()]).toEqual([
    409,
    { error: 'This website is already here.', code: 'site_exists' },
  ]);
  for (let count = 1; count < maximumSites; count += 1) {
    const added = await send('POST', '/sites', { domain: `shop-${String(count)}.example` });
    expect(added.statusCode).toBe(201);
  }
  const answers = await Promise.all(
    ['a.example', 'b.example'].map((domain) => send('POST', '/sites', { domain })),
  );
  expect(answers.map(({ statusCode }) => statusCode)).toEqual([409, 409]);
});

test.each([
  { domain: 'localhost' },
  { domain: '127.0.0.1' },
  { domain: 'http://[::1]/' },
  { domain: 'not a domain' },
])('refuses the address %j', async (body) => {
  expect((await openWorkspace().send('POST', '/sites', body)).statusCode).toBe(400);
});

test.each([
  { quietPaths: ['/'] },
  { officeAddresses: ['office'] },
  { officeAddresses: ['0.0.0.0/0'] },
  { domain: 'evil.example' },
  { publicKey: 'sw_a' },
])('refuses the change %j', async (change) => {
  const { id, send } = await openSite();
  expect((await send('PATCH', `/sites/${id}`, change)).statusCode).toBe(400);
});

test('checks the installation, once for a double click, and remembers the result', async () => {
  const { id, publicKey, read, send } = await openSite();
  world.page = {
    ...{ kind: 'page', url: 'https://shop.example/', status: 200, headers: {}, addresses: [] },
    ...{ isCut: false },
    text: `<script async src="https://app.example/signals.js?site=${publicKey}"></script>`,
  };
  world.fetches = 0;

  const first = installCheckSchema.parse((await send('POST', `/sites/${id}/check`)).json());
  const second = installCheckSchema.parse((await send('POST', `/sites/${id}/check`)).json());

  expect(first.steps.map(({ state }) => state)).toEqual(['passed', 'passed', 'passed', 'waiting']);
  expect(second).toEqual(first);
  expect(world.fetches).toBe(1);
  expect((await read()).check).toEqual(first);

  world.at = new Date(world.at.getTime() + 6000);
  await send('POST', `/sites/${id}/check`);
  expect(world.fetches).toBe(2);
});

test('opens a website once, however many people check it at the same moment', async () => {
  const { id, send } = await openSite();
  world.page = { kind: 'no_answer' };
  world.fetches = 0;

  const answers = await Promise.all(
    Array.from({ length: 8 }, () => send('POST', `/sites/${id}/check`)),
  );

  expect(answers.map(({ statusCode }) => statusCode)).toEqual(Array(8).fill(200));
  expect(world.fetches).toBe(3);
});

test('websites of another workspace do not exist', async () => {
  const { id, read } = await openSite();
  const { send } = openWorkspace();
  const statuses = [
    await send('PATCH', `/sites/${id}`, { readsForms: true }),
    await send('POST', `/sites/${id}/check`),
    await send('DELETE', `/sites/${id}`),
    await send('DELETE', '/sites/none'),
  ].map(({ statusCode }) => statusCode);
  expect(statuses).toEqual([404, 404, 404, 404]);
  expect(await read()).toMatchObject({ readsForms: false, check: null });
});
