import { countries } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createSampleSiteCheck, sampleStores } from '../src/fake-treg/index.ts';
import {
  describeCompanyFilters,
  isExactCount,
  listCompanyBranches,
  readCompanyName,
  readCompanyPagePrice,
  readCompanyPageSize,
} from '../src/index.ts';
import { companySearchId } from '../src/treg/index.ts';
import type { CompanyPage, TregClient } from '../src/treg/index.ts';
import { now, openTestClient, readFound, sumCosts } from './open-test-client.ts';

const gulf = ['AE', 'BH', 'KW', 'OM', 'QA', 'SA'];
const query = {
  technologies: ['salla' as const],
  match: 'any' as const,
  countries: gulf,
  seenWithinDays: 180 as const,
};
const [salla] = listCompanyBranches(query);
if (salla === undefined) {
  throw new Error('There is no branch.');
}
const filters = describeCompanyFilters(query, salla, { scope: 'with_unknown', at: now });
const request = {
  workspaceId: 'workspace-1',
  filters,
  cursor: null,
  seenBefore: 0,
  limit: 100,
  purpose: 'build' as const,
  idempotencyKey: 'build-0-1',
};

function answerWith(statusCode: number, result: unknown, costMicros = 0) {
  return {
    kind: 'provider' as const,
    status: 200,
    costMicros,
    body: { status_code: 20_000, tasks: [{ status_code: statusCode, result }] },
  };
}

test('sends one task with the exact price of a full page', async () => {
  const { client, requests } = openTestClient();
  await client.searchCompanies(request);

  const others = countries.map(({ code }) => code).filter((code) => !gulf.includes(code));
  expect(requests[0]?.url).toBe(`https://treg.example/call/${companySearchId}`);
  expect(requests[0]?.headers.get('Idempotency-Key')).toBe('build-0-1');
  expect(requests[0]?.headers.get('X-Treg-Route-Max-Cost')).toBe('0.132000');
  await expect(requests[0]?.json()).resolves.toEqual([
    {
      search_terms: ['cdn.salla.network'],
      mode: 'entry',
      filters: [
        ['country_iso_code', 'not_in', others],
        'and',
        ['last_visited', '>', '2026-06-29 00:00:00 +00:00'],
      ],
      order_by: ['domain_rank,desc'],
      limit: 100,
    },
  ]);
  expect(others).not.toContain('SA');
  expect(readCompanyPagePrice(100)).toBe(132_000);
});

test.each([
  [1, 1, 5],
  [25, 1, 32],
  [25, 2, 16],
  [80, 1, 100],
  [100, 1, 63],
  [100, 2, 63],
  [1000, 2, 90],
  [50_000, 2, 100],
])('to add %i companies from %i searches it reads pages of %i', (requested, searches, size) => {
  expect(readCompanyPageSize(requested, searches)).toBe(size);
});

test('asks only for the countries chosen, or for no country at all', () => {
  const describe = (selected: string[], scope: 'known' | 'with_unknown') =>
    describeCompanyFilters({ ...query, countries: selected }, salla, { scope, at: now }).conditions;
  const seen = ['last_visited', '>', '2026-06-29 00:00:00 +00:00'];

  expect(describe(['SA'], 'known')).toEqual([['country_iso_code', 'in', ['SA']], seen]);
  expect(describe([], 'known')).toEqual([seen]);
  expect(describe([], 'with_unknown')).toEqual([seen]);
});

test('searches each tool on its own, or all of them together', () => {
  const any = listCompanyBranches({ technologies: ['salla', 'zid'], match: 'any' });
  const all = listCompanyBranches({ technologies: ['tabby', 'woocommerce'], match: 'all' });

  expect(any.map(({ terms }) => terms)).toEqual([['cdn.salla.network'], ['media.zid.store']]);
  expect(all).toEqual([
    {
      technologies: ['tabby', 'woocommerce'],
      terms: ['tabby_installment', 'wp-content/plugins/woocommerce/'],
      mode: 'strict_entry',
    },
  ]);
  expect(isExactCount(any)).toBe(true);
  expect(isExactCount(all)).toBe(true);
  expect(
    isExactCount(listCompanyBranches({ technologies: ['salla', 'tabby'], match: 'any' })),
  ).toBe(false);
});

async function readEveryPage(client: TregClient) {
  const domains: string[] = [];
  let page: Omit<CompanyPage, 'companies'> = { cursor: null, isLast: false, total: 0 };
  while (!page.isLast) {
    const found = readFound(
      await client.searchCompanies({
        ...request,
        cursor: page.cursor,
        seenBefore: domains.length,
        idempotencyKey: `build-0-${String(domains.length)}`,
      }),
    );
    domains.push(...found.companies.map(({ domain }) => domain));
    page = found;
  }
  return { domains, total: page.total };
}

test('reads page after page with the place the source gave', async () => {
  const { client, treg } = openTestClient();
  const { domains, total } = await readEveryPage(client);

  expect(domains).toHaveLength(total);
  expect(new Set(domains).size).toBe(total);
  expect(total).toBeGreaterThan(200);
  expect(sumCosts(treg)).toBe(treg.calls.length * 12_000 + total * 1200);
});

test('keeps clean facts and nothing else', async () => {
  const { client, treg } = openTestClient();
  const item = {
    domain: 'Shop-One.example',
    title: ' متجر المثال ',
    description: 'secret',
    country_iso_code: 'WW',
    phone_numbers: ['+966500000101', 5, ''],
    emails: null,
    social_graph_urls: ['https://twitter.com/example'],
  };
  const result = { total_count: 3, offset_token: 'next', items: [item, { domain: null }, 'x'] };
  treg.script(companySearchId, [answerWith(20_000, [result], 15_600)]);

  const outcome = await client.searchCompanies(request);
  expect(outcome).toMatchObject({ charge: { micros: 15_600, source: 'treg' } });
  expect(readFound(outcome)).toEqual({
    total: 3,
    cursor: 'next',
    isLast: true,
    companies: [
      {
        domain: 'shop-one.example',
        title: 'متجر المثال',
        country: null,
        emails: [],
        phones: ['+966500000101'],
        links: ['https://twitter.com/example'],
      },
    ],
  });
});

test.each([
  [answerWith(20_000, [{ total_count: 0, items: null }]), { kind: 'found' }],
  [answerWith(40_102, null), { kind: 'found' }],
  [answerWith(40_501, null), { kind: 'failed_final', reason: 'rejected' }],
  [answerWith(40_202, null), { kind: 'failed_final', reason: 'answer_unreadable' }],
  [answerWith(40_209, null), { kind: 'failed_final', reason: 'answer_unreadable' }],
  [answerWith(50_000, [null]), { kind: 'failed_final', reason: 'answer_unreadable' }],
  [answerWith(20_000, null), { kind: 'failed_final', reason: 'answer_unreadable' }],
  [
    { kind: 'provider', status: 500, body: {}, costMicros: 0 },
    { kind: 'failed_final', reason: 'provider_failed' },
  ],
  [{ kind: 'answer_then_drop' }, { kind: 'unknown_charge' }],
] as const)('reads the inner answer of %j', async (answer, expected) => {
  const { client, treg } = openTestClient();
  treg.script(companySearchId, [answer]);
  await expect(client.searchCompanies(request)).resolves.toMatchObject(expected);
});

test('pays once when the same page is asked for again', async () => {
  const { client, treg } = openTestClient();
  treg.script(companySearchId, [{ kind: 'answer_then_drop' }]);
  await client.searchCompanies(request);
  const cost = sumCosts(treg);

  await expect(client.searchCompanies(request)).resolves.toMatchObject({
    kind: 'found',
    charge: { micros: 132_000 },
  });
  expect(sumCosts(treg)).toBe(cost);
});

test('refuses a place that belongs to another search', async () => {
  const { client } = openTestClient();
  const first = readFound(await client.searchCompanies(request));
  const other = { ...request, limit: 50, cursor: first.cursor, idempotencyKey: 'other' };
  await expect(client.searchCompanies(other)).resolves.toMatchObject({ reason: 'rejected' });
});

test.each([
  ['متجر الورد | أفضل الهدايا', 'متجر الورد'],
  ['الرئيسية - متجر الورد', 'متجر الورد'],
  ['Rose & Oud – Free delivery', 'Rose & Oud'],
  ['Al-Noor Shop', 'Al-Noor Shop'],
  ['Home', 'shop.example'],
  ['الرئيسية', 'shop.example'],
  [' | ', 'shop.example'],
  ['', 'shop.example'],
  ['\u200fمتجر\n  العود\u200f', 'متجر العود'],
])('names the company of the title %j', (title, name) => {
  expect(readCompanyName(title, 'shop.example')).toBe(name);
});

test('the sample stores are invented and cover the hard cases', async () => {
  const check = createSampleSiteCheck(() => now);
  const states = new Set(sampleStores.map(({ state }) => state));
  const domains = sampleStores.map(({ domain }) => domain);

  expect(sampleStores.length).toBeGreaterThanOrEqual(400);
  expect(new Set(domains).size).toBe(domains.length);
  expect(domains.every((domain) => domain.endsWith('.example'))).toBe(true);
  expect(states).toEqual(new Set(['live', 'gone', 'blocked']));
  expect(sampleStores.some(({ rawPhones }) => rawPhones.includes('966123456789'))).toBe(true);
  expect(sampleStores.some(({ sourceCountry }) => sourceCountry === null)).toBe(true);
  await expect(check('unknown.example')).resolves.toMatchObject({ state: 'blocked' });
  const live = sampleStores.find(
    ({ state, technologies }) => state === 'live' && technologies.length === 1,
  );
  await expect(check(live?.domain ?? '')).resolves.toMatchObject({
    state: 'live',
    technologies: live?.technologies,
  });
});
