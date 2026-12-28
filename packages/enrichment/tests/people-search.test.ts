import { expect, test } from 'vitest';
import type { PeopleFilters } from '../src/index.ts';
import type { TregClient } from '../src/treg/index.ts';
import { openTestClient, readFound } from './open-test-client.ts';

const workspaceId = 'workspace-1';
const search = 'dropleads.people.search';
const preview = { workspaceId, page: 1, purpose: 'preview' } as const;

async function readEveryPage(client: TregClient, filters: PeopleFilters) {
  const names: string[] = [];
  let total: number;
  let isLast: boolean;
  let page = 1;
  do {
    const found = readFound(await client.searchPeople({ ...preview, filters, page }));
    names.push(...found.people.map(({ name }) => name));
    ({ isLast, total } = found);
    page += 1;
  } while (!isLast);
  return { names, total };
}

test('reads both spellings of a person the same way', async () => {
  const { client, treg } = openTestClient();
  const linkedin = 'https://www.linkedin.com/in/ada-example';
  const camelCase = {
    fullName: 'Ada Example',
    title: ' Head of Sales ',
    companyName: 'Acme',
    linkedinUrl: linkedin,
    companySize: '201-500',
    industry: 'computer software',
    email: null,
  };
  const snakeCase = {
    first_name: 'Ada',
    last_name: 'Example',
    title: 'Head of Sales',
    organization_name: 'Acme',
    linkedin_url: linkedin,
    organization_industry: 'computer software',
    companySize: '201-500',
  };
  const others = [
    { title: 'Nobody' },
    { fullName: 'Bob Example', linkedinUrl: 'https://linkedin.com/company/acme' },
  ];
  treg.script(search, [
    {
      kind: 'provider',
      status: 200,
      costMicros: 0,
      body: { data: { leads: [camelCase, snakeCase, ...others], total: 4 } },
    },
  ]);
  const page = readFound(
    await client.searchPeople({ ...preview, filters: { jobTitles: ['Head of Sales'] } }),
  );
  const ada = {
    name: 'Ada Example',
    jobTitle: 'Head of Sales',
    company: 'Acme',
    linkedinUrl: linkedin,
    industry: 'computer software',
    companySize: '201-500',
  };
  const bob = {
    name: 'Bob Example',
    jobTitle: '',
    company: '',
    linkedinUrl: '',
    industry: '',
    companySize: '',
  };

  expect(page).toEqual({ people: [ada, ada, bob], total: 4, isLast: true });
});

test('does not take a short page for the last one', async () => {
  const { client, treg } = openTestClient();
  const leads = Array.from({ length: 47 }, (_, index) => ({ fullName: `Ada Example ${index}` }));
  const body = { data: { leads, total: 120 }, pagination: { totalPages: 3 } };
  const answer = { kind: 'provider', status: 200, costMicros: 0, body } as const;
  treg.script(search, [answer, answer]);
  const filters = { countries: ['Germany'] };

  expect(readFound(await client.searchPeople({ ...preview, filters })).isLast).toBe(false);
  expect(readFound(await client.searchPeople({ ...preview, filters, page: 3 })).isLast).toBe(true);
});

test('agrees on the total, the count and the rows, apart from people who opted out', async () => {
  const { client } = openTestClient();
  const filters = { countries: ['Germany'] };
  const { names, total } = await readEveryPage(client, filters);
  const count = readFound(await client.countPeople({ workspaceId, filters }));

  expect(count).toBe(total);
  expect(total - names.length).toBeGreaterThanOrEqual(0);
  expect(total - names.length).toBeLessThanOrEqual(3);
  expect(new Set(names).size).toBe(names.length);
});

test('sends the key of a list build page', async () => {
  const { client, requests } = openTestClient();
  const filters = { countries: ['Germany'] };
  await client.searchPeople({
    workspaceId,
    filters,
    page: 2,
    purpose: 'build',
    idempotencyKey: 'build-0-2',
  });

  expect(requests[0]?.headers.get('Idempotency-Key')).toBe('build-0-2');
  await expect(requests[0]?.json()).resolves.toEqual({
    filters,
    pagination: { page: 2, limit: 50 },
  });
});

test.each([[{}], [{ jobTitles: [] }], [{ customEmployeeRange: {} }]])(
  'refuses to search the whole directory with %j',
  async (filters) => {
    const { client, requests } = openTestClient();

    await expect(client.searchPeople({ ...preview, filters })).rejects.toThrow('filter');
    await expect(client.countPeople({ workspaceId, filters })).rejects.toThrow('filter');
    expect(requests).toEqual([]);
  },
);

test.each([
  [{ kind: 'provider', status: 500, body: {} }],
  [{ kind: 'provider', status: 429, body: {}, costMicros: 0 }],
  [{ kind: 'drop' }],
] as const)('tries a free search again after %j', async (answer) => {
  const { client, treg } = openTestClient();
  treg.script(search, [answer]);

  await expect(
    client.searchPeople({ ...preview, filters: { countries: ['Germany'] } }),
  ).resolves.toMatchObject({
    kind: 'failed_retryable',
    reason: 'provider_failed',
    retryAfterMs: 5000,
  });
});

test('still answers a preview while list builds run at full speed', async () => {
  const { client, treg } = openTestClient();
  const filters = { countries: ['Germany'] };
  const builds = await Promise.all(
    Array.from({ length: 60 }, (_, index) =>
      client.searchPeople({ workspaceId, filters, page: index + 1, purpose: 'build' }),
    ),
  );

  expect(builds.filter(({ kind }) => kind === 'found')).toHaveLength(40);
  expect(builds.at(-1)).toMatchObject({ reason: 'rate_limited', countsAsSend: false });
  await expect(client.searchPeople({ ...preview, filters })).resolves.toMatchObject({
    kind: 'found',
  });
  expect(treg.calls).toHaveLength(41);
});
