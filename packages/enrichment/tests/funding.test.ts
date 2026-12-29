import { chooseCompanyNames, confirmRound, isFundingHeadline } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { sampleCompanies } from '../src/fake-treg/index.ts';
import type { NewsQuery } from '../src/index.ts';
import { now, openTestClient, readFound, sumCosts } from './open-test-client.ts';

const news = 'crawl4ai.google.serp.news';
const events = 'predictleads.companies.financing_events';
const query: NewsQuery = { names: ['Sarwa'], arabicEdition: null, days: 8 };
const row = {
  published: 'Mon, 07 Dec 2026 08:30:00 GMT',
  source: 'Zawya',
  title: 'UAE fintech Sarwa secures $40m in Series C funding round - Zawya',
  url: 'https://news.google.com/rss/articles/abc?oc=5',
  summary: '<a href="https://news.google.com/x">UAE fintech Sarwa</a>',
};
const company = (id: string, name: string, domain: string) => ({
  ...{ id, type: 'company' },
  attributes: { domain, company_name: name, ticker: null },
});
const toCompany = (id: string) => ({ id, type: 'company' });
const seriesC = {
  id: 'round-c',
  type: 'financing_event',
  attributes: {
    effective_date: '2026-12-07',
    found_at: '2026-12-07T06:00:00+02:00',
    categories: ['series', 'series_c'],
    financing_type: 'Series C',
    financing_type_normalized: 'series_c',
    amount: '$40 million',
    amount_normalized: 40_000_000,
    source_urls: [
      'https://times.example/banking/adfw-day-one',
      'https://www.zawya.example/2026/sarwa-lands-40m',
    ],
  },
  relationships: {
    company: { data: toCompany('sarwa') },
    investors: { data: [toCompany('one'), toCompany('two'), toCompany('nobody')] },
  },
};
const included = [
  company('sarwa', 'Sarwa', 'sarwa.co'),
  company('one', 'Mubadala', 'mubadala.com'),
  company('two', '500 Global', '500.co'),
  company('other', 'Other', 'other.example'),
];

function answerWith(body: object, costMicros: number, status = 200) {
  return { kind: 'provider' as const, status, costMicros, body };
}

test('searches the news for a company under the price of one answer', async () => {
  const { client, requests } = openTestClient();
  await client.searchFundingNews({ ...query, idempotencyKey: 'news-1' });
  await client.searchFundingNews({
    ...{ names: ['Tamara', 'تمارا'], arabicEdition: 'SA', days: 30, idempotencyKey: 'news-2' },
  });

  expect(requests[0]?.url).toBe(`https://treg.example/call/${news}`);
  expect(requests[0]?.headers.get('X-Treg-Route-Max-Cost')).toBe('0.000140');
  expect(requests[0]?.headers.get('X-Treg-Meta')).toBe('workspace=signals');
  expect(requests[0]?.headers.get('Cache-Control')).toBe('no-cache');
  await expect(requests[0]?.json()).resolves.toEqual({
    query: '"Sarwa" (raises OR funding OR "Series A" OR "Series B" OR seed) when:8d',
    country: 'us',
    lang: 'en',
    limit: 50,
  });
  await expect(requests[1]?.json()).resolves.toEqual({
    query: '("Tamara" OR "تمارا") (تمويل OR جولة OR استثمار OR تجمع) when:30d',
    country: 'sa',
    lang: 'ar',
    limit: 50,
  });
});

test('never asks the news about nobody', async () => {
  const { client, requests } = openTestClient();
  await expect(
    client.searchFundingNews({ ...query, names: [' "'], idempotencyKey: 'x' }),
  ).rejects.toThrow('name');
  await expect(
    client.findFundingEvents({ companyDomain: '', idempotencyKey: 'x' }),
  ).rejects.toThrow('website address');
  expect(requests).toEqual([]);
});

test('reads the articles and drops what is not one', async () => {
  const { client, treg } = openTestClient();
  const rows = [
    row,
    { ...row, url: 'javascript:alert(1)' },
    { ...row, published: 'last week' },
    { ...row, title: null },
    'x',
  ];
  const article = {
    title: 'UAE fintech Sarwa secures $40m in Series C funding round',
    publisher: 'Zawya',
    link: row.url,
    publishedAt: new Date('2026-12-07T08:30:00Z'),
  };
  treg.script(news, [
    answerWith({ data: { rows } }, 140),
    answerWith({ rows: [row] }, 140),
    answerWith({ data: { rows: [], empty_reason: 'google_no_results' } }, 0),
    answerWith({ error: 'x' }, 0),
  ]);
  const search = (idempotencyKey: string) => client.searchFundingNews({ ...query, idempotencyKey });
  expect(readFound(await search('a'))).toEqual([article]);
  expect(readFound(await search('b'))).toEqual([article]);
  expect(readFound(await search('c'))).toEqual([]);
  await expect(search('d')).resolves.toMatchObject({ reason: 'answer_unreadable' });
});

test('reads the rounds of the company with that address, with who invested', async () => {
  const { client, requests, treg } = openTestClient();
  const { attributes, relationships } = seriesC;
  const old = {
    ...{ ...seriesC, id: 'round-b' },
    attributes: {
      ...{ ...attributes, effective_date: '2021-08-23', financing_type_normalized: null },
      ...{ categories: ['venture'], amount: null, amount_normalized: null, source_urls: [] },
    },
    relationships: { ...relationships, investors: { data: [] } },
  };
  const others = {
    ...{ ...seriesC, id: 'round-x' },
    relationships: { ...relationships, company: { data: toCompany('other') } },
  };
  const conference = {
    ...{ ...seriesC, id: 'round-a' },
    attributes: { ...attributes, source_urls: ['https://sarwa.times.example/adfw-day-one'] },
  };
  treg.script(events, [
    answerWith({ data: [seriesC, old, others, conference, { id: 'x' }], included }, 40_000),
  ]);

  const outcome = await client.findFundingEvents({
    companyDomain: 'sarwa.co',
    idempotencyKey: 'story-0',
  });
  expect(outcome).toMatchObject({ charge: { micros: 40_000 } });
  expect(readFound(outcome)).toEqual([
    {
      ...{ id: 'round-c', round: 'Series C', amount: 40_000_000, happenedOn: '2026-12-07' },
      foundAt: new Date('2026-12-07T04:00:00Z'),
      investors: ['Mubadala', '500 Global'],
      link: 'https://www.zawya.example/2026/sarwa-lands-40m',
    },
    {
      ...{ id: 'round-b', round: '', amount: null, happenedOn: '2021-08-23' },
      foundAt: new Date('2026-12-07T04:00:00Z'),
      investors: [],
      link: null,
    },
    expect.objectContaining({ id: 'round-a', link: null }),
  ]);
  const url = new URL(requests[0]?.url ?? '');
  expect(url.pathname).toBe(`/call/${events}`);
  expect(Object.fromEntries(url.searchParams)).toEqual({
    company_id_or_domain: 'sarwa.co',
    limit: '1000',
  });
  expect(requests[0]?.headers.get('X-Treg-Route-Max-Cost')).toBe('0.040000');
  expect(requests[0]?.headers.get('Cache-Control')).toBe('no-cache');
});

test('a company the second source does not know costs its price too', async () => {
  const { client, treg } = openTestClient();
  treg.script(events, [answerWith({ error: { type: 'not_found' } }, 40_000, 404)]);
  await expect(
    client.findFundingEvents({ companyDomain: 'nobody.example', idempotencyKey: 'x' }),
  ).resolves.toMatchObject({ kind: 'not_found', charge: { micros: 40_000 } });
});

test('in the sample some companies raise money, and the second source knows the round', async () => {
  const { client, treg } = openTestClient();
  let confirmed = 0;
  for (const { domain, name } of sampleCompanies.slice(0, 40)) {
    const names = chooseCompanyNames(domain, [name]);
    const articles = readFound(
      await client.searchFundingNews({ ...query, names, days: 30, idempotencyKey: `n ${domain}` }),
    );
    for (const { publishedAt, title } of articles) {
      expect(isFundingHeadline(title, names)).toBe(true);
      const found = readFound(
        await client.findFundingEvents({ companyDomain: domain, idempotencyKey: `r ${domain}` }),
      );
      const story = { firstPublishedAt: publishedAt, lastPublishedAt: publishedAt, amounts: [] };
      confirmed += confirmRound(story, found, now) === undefined ? 0 : 1;
    }
  }
  expect(confirmed).toBeGreaterThan(2);
  expect(confirmed).toBeLessThan(25);
  expect(sumCosts(treg)).toBeGreaterThan(0);
});
