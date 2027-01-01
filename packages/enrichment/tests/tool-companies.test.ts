import { expect, test } from 'vitest';
import { sampleCompanies } from '../src/fake-treg/index.ts';
import { openTestClient, readFound, sumCosts } from './open-test-client.ts';

const namesId = 'theirstack.catalog.keywords';
const companiesId = 'theirstack.companies.search';
const query = { slugs: ['clay'], countryCodes: [], domains: [], employees: {} };
const request = {
  ...{ workspaceId: 'workspace-1', query, limit: 10, page: 0 },
  ...{ purpose: 'preview' as const, idempotencyKey: 'search-1' },
};

function answerWith(body: unknown, costMicros = 0) {
  return { kind: 'provider' as const, status: 200, costMicros, body };
}

test('looks up tools by a part of their name, at no cost', async () => {
  const { client, requests, treg } = openTestClient();

  const tools = readFound(await client.findTools({ workspaceId: 'workspace-1', text: 'cla' }));

  expect(tools[0]).toEqual({
    name: 'Clay',
    slug: 'clay',
    companyCount: Math.ceil(sampleCompanies.length / 9),
  });
  expect(requests[0]?.url).toBe(
    `https://treg.example/call/${namesId}?q=cla&limit=20&keyword_type=technology`,
  );
  expect(sumCosts(treg)).toBe(0);
});

test('leaves out a tool without a name, and reads a missing count as zero', async () => {
  const { client, treg } = openTestClient();
  treg.script(namesId, [
    answerWith({ data: [{ slug: 'clay' }, { name: 'Clay', slug: 'clay', companies: null }] }),
    answerWith({ rows: [] }),
  ]);
  const ask = () => client.findTools({ workspaceId: 'workspace-1', text: 'clay' });

  expect(readFound(await ask())).toEqual([{ name: 'Clay', slug: 'clay', companyCount: 0 }]);
  expect((await ask()).kind).not.toBe('found');
});

test('finds the companies page by page, and never pays above the full page', async () => {
  const { client, requests, treg } = openTestClient();

  const first = readFound(await client.searchToolCompanies(request));
  const second = readFound(
    await client.searchToolCompanies({ ...request, page: 1, idempotencyKey: 'search-2' }),
  );

  expect(first).toMatchObject({ total: Math.ceil(sampleCompanies.length / 9), isLast: false });
  expect(new Set([...first.domains, ...second.domains]).size).toBe(20);
  expect(requests[0]?.headers.get('X-Treg-Route-Max-Cost')).toBe('0.270000');
  expect(requests[0]?.headers.get('Idempotency-Key')).toBe('search-1');
  await expect(requests[0]?.json()).resolves.toEqual({
    company_technology_slug_or: ['clay'],
    include_total_results: true,
    limit: 10,
    page: 0,
  });
  expect(sumCosts(treg)).toBe(540_000);
});

test('narrows the companies by country, size and website', async () => {
  const { client, requests } = openTestClient();
  const [company] = sampleCompanies;
  const domains = [company?.domain ?? ''];
  const narrowed = {
    ...query,
    countryCodes: ['AE', 'SA'],
    domains,
    employees: { min: 50, max: 90 },
  };

  await client.searchToolCompanies({ ...request, query: narrowed, limit: 1 });

  await expect(requests[0]?.json()).resolves.toMatchObject({
    company_country_code_or: ['AE', 'SA'],
    company_domain_or: domains,
    min_employee_count: 50,
    max_employee_count: 90,
  });
});

test('knows the last page, and skips a company without a website', async () => {
  const { client, treg } = openTestClient();
  treg.script(companiesId, [
    answerWith({
      data: [{ domain: 'https://www.Acme.example/' }, { domain: null }, { domain: 'acme.example' }],
      metadata: { total_results: 3 },
    }),
  ]);

  expect(readFound(await client.searchToolCompanies({ ...request, limit: 3 }))).toEqual({
    domains: ['acme.example'],
    total: 3,
    isLast: true,
  });
});

test('asks nothing without a tool', async () => {
  const { client, treg } = openTestClient();

  await expect(
    client.searchToolCompanies({ ...request, query: { ...query, slugs: [] } }),
  ).rejects.toThrow('needs at least one tool');
  expect(treg.calls).toEqual([]);
});
