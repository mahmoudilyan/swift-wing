import { afterEach, expect, test, vi } from 'vitest';
import {
  createSampleCareersReader,
  sampleCompanies,
  sampleStores,
} from '../src/fake-treg/index.ts';
import { describeJobQuestions, jobPageSize, readJobPagePrice } from '../src/index.ts';
import type { JobPostPage, JobPostQuery } from '../src/index.ts';
import { openTestClient, readFound, sumCosts } from './open-test-client.ts';

const search = 'hirebase.jobs.new';
const count = 'hirebase.jobs.search.count';
const reader = 'firecrawl.web.scrape';
const domains = sampleCompanies.slice(0, 40).map(({ domain }) => domain);
const query: JobPostQuery = {
  companyDomains: ['noor.example'],
  words: ['Head of "Sales"', 'Buyer'],
  question: 'title',
  from: new Date('2026-12-25T20:00:00.000Z'),
  to: new Date('2026-12-26T20:00:00.000Z'),
  limit: 100,
  cursor: null,
};
const request = { ...query, idempotencyKey: 'page-1' };
const job = {
  _id: 'post-1',
  job_title: 'Head of Sales',
  application_link: 'https://jobs.example/1',
  location_raw: 'Riyadh, Saudi Arabia',
  locations: [{ city: 'Riyadh', region: null, country: 'Saudi Arabia' }],
  date_posted: '2026-12-26',
  first_ingested: '2026-12-26T09:00:00.978000',
  company_name: 'Noor',
  company_link: 'https://www.noor.example/about',
  description: '<p>Lead sales &amp; marketing</p>',
  skills: ['Negotiation'],
};

function answerWith(body: object, costMicros = 0) {
  return { kind: 'provider' as const, status: 200, costMicros, body };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

test('asks for the posts of the companies in the period, at the highest price of a page', async () => {
  const { client, requests } = openTestClient();
  await client.findJobPosts(request);

  expect(requests[0]?.url).toBe(`https://treg.example/call/${search}`);
  expect(requests[0]?.headers.get('X-Treg-Route-Max-Cost')).toBe('0.175000');
  expect(requests[0]?.headers.get('X-Treg-Meta')).toBe('workspace=signals');
  await expect(requests[0]?.json()).resolves.toEqual({
    company_domains: ['noor.example'],
    ingested_after: '2026-12-25T20:00:00.000Z',
    ingested_before: '2026-12-26T20:00:00.000Z',
    sort_by: 'first_ingested',
    sort_order: 'asc',
    limit: 100,
    job_titles: ['"Head of Sales"', '"Buyer"'],
  });
  expect(readJobPagePrice(jobPageSize)).toBe(175_000);
});

test('asks for the words of the text in a question of its own', async () => {
  const { client, requests } = openTestClient();
  await client.findJobPosts({ ...request, question: 'text' });
  const body: unknown = await requests[0]?.json();
  expect(body).toMatchObject({ keywords: ['"Head of Sales"', '"Buyer"'] });
  expect(body).not.toHaveProperty('job_titles');
  expect(describeJobQuestions('title')).toEqual(['title']);
  expect(describeJobQuestions('post')).toEqual(['title', 'text']);
});

test.each([
  ['no company', { companyDomains: [] }],
  ['an empty company', { companyDomains: ['noor.example', ' '] }],
  ['more companies than fit', { companyDomains: Array.from({ length: 101 }, () => 'a.example') }],
  ['no words', { words: [] }],
  ['only signs as words', { words: ['"'] }],
])('never asks the source with %s', async (_, changes) => {
  const { client, requests } = openTestClient();
  await expect(client.findJobPosts({ ...request, ...changes })).rejects.toThrow('job posts');
  expect(requests).toEqual([]);
});

test('never counts the posts of all companies', async () => {
  const { client, requests } = openTestClient();
  await expect(client.countJobPosts('')).rejects.toThrow('job posts');
  expect(requests).toEqual([]);
});

test('reads the facts of a post and drops what is not a post', async () => {
  const { client, treg } = openTestClient();
  const jobs = [
    job,
    { ...job, _id: 'post-2', location_raw: null, date_posted: null },
    { ...job, _id: 'post-3', application_link: 'javascript:alert(1)' },
    { ...job, _id: 'post-7', application_link: 'https://jobs.example/\uD800' },
    { ...job, _id: 'post-4', job_title: ' ' },
    { ...job, _id: 'post-5', first_ingested: null },
    { ...job, _id: 'post-6', company_link: null },
    'x',
  ];
  treg.script(search, [
    answerWith({ jobs, next_cursor: 'next', title_fallback: null, keyword_fallback: null }, 14_000),
  ]);

  const outcome = await client.findJobPosts(request);
  expect(outcome).toMatchObject({ charge: { micros: 14_000 } });
  const read = {
    id: 'post-1',
    title: 'Head of Sales',
    text: 'Lead sales & marketing Negotiation',
    link: 'https://jobs.example/1',
    place: 'Riyadh, Saudi Arabia',
    publishedOn: '2026-12-26',
    savedAt: new Date('2026-12-26T09:00:00.978Z'),
    companyDomain: 'noor.example',
  };
  expect(readFound(outcome)).toEqual({
    posts: [
      read,
      { ...read, id: 'post-2' },
      { ...read, id: 'post-7', link: 'https://jobs.example/%EF%BF%BD' },
    ],
    cursor: 'next',
    paidPosts: 8,
  });
});

test.each([
  ['2026-12-26T09:00:00.978000', 'America/New_York'],
  ['2026-12-26T09:00:00.978000', 'Asia/Riyadh'],
  ['2026-12-26T09:00:00.978Z', 'America/New_York'],
  ['2026-12-26T12:00:00.978+03:00', 'America/New_York'],
])('reads the time %s the same on a computer in %s', async (first_ingested, zone) => {
  vi.stubEnv('TZ', zone);
  expect(new Date().getTimezoneOffset()).not.toBe(0);
  const { client, treg } = openTestClient();
  treg.script(search, [answerWith({ jobs: [{ ...job, first_ingested }] }, 1750)]);
  const [post] = readFound(await client.findJobPosts(request)).posts;
  expect(post?.savedAt).toEqual(new Date('2026-12-26T09:00:00.978Z'));
});

test.each([
  ['TELECOMMUTE; Amman, Amman Governorate, Jordan', [], 'Amman, Amman Governorate, Jordan'],
  ['Riyadh; Jeddah', [], 'Riyadh; Jeddah'],
  ['TELECOMMUTE', [{ city: 'Amman', country: 'Jordan' }], 'Amman, Jordan'],
  ['TELECOMMUTE', [], 'Remote'],
  ['', [], ''],
])('reads the place "%s"', async (location_raw, locations, place) => {
  const { client, treg } = openTestClient();
  treg.script(search, [answerWith({ jobs: [{ ...job, location_raw, locations }] }, 1750)]);
  expect(readFound(await client.findJobPosts(request)).posts).toMatchObject([{ place }]);
});

test.each(['title_fallback', 'keyword_fallback'])(
  'counts nothing when the source loosened the search: %s',
  async (field) => {
    const { client, treg } = openTestClient();
    treg.script(search, [
      answerWith({ jobs: [job], next_cursor: 'next', [field]: { used: ['sales'] } }, 1750),
    ]);
    expect(readFound(await client.findJobPosts(request))).toEqual({
      ...{ posts: [], cursor: null, paidPosts: 1 },
    });
  },
);

test('an answer that is not a page of posts is a failure', async () => {
  const { client, treg } = openTestClient();
  treg.script(search, [answerWith({ error: 'x' })]);
  await expect(client.findJobPosts(request)).resolves.toMatchObject({
    kind: 'failed_final',
    reason: 'answer_unreadable',
  });
});

test('the sample source answers page after page, once for each post', async () => {
  const { client, treg } = openTestClient();
  const found: string[] = [];
  let cursor: string | null = null;
  let page = 0;
  do {
    const answer: JobPostPage = readFound(
      await client.findJobPosts({
        ...request,
        ...{ companyDomains: domains, words: ['Manager'], limit: 3, cursor },
        from: new Date('2026-12-20T00:00:00.000Z'),
        idempotencyKey: `sample-${String((page += 1))}`,
      }),
    );
    found.push(...answer.posts.map(({ id }) => id));
    cursor = answer.cursor;
  } while (cursor !== null);

  expect(found.length).toBeGreaterThan(6);
  expect(new Set(found).size).toBe(found.length);
  expect(sumCosts(treg)).toBe(found.length * 1750);
});

test('says for nothing whether the source knows a company', async () => {
  const { client, requests, treg } = openTestClient();
  expect(readFound(await client.countJobPosts(domains[0] ?? ''))).toBeGreaterThan(0);
  expect(readFound(await client.countJobPosts('unknown.example'))).toBe(0);
  expect(requests[1]?.url).toBe(`https://treg.example/call/${count}`);
  await expect(requests[1]?.json()).resolves.toEqual({
    company_domains: ['unknown.example'],
    limit: 0,
  });
  expect(sumCosts(treg)).toBe(0);
});

test('reads a web page under a fixed highest price', async () => {
  const { client, requests, treg } = openTestClient();
  treg.script(reader, [
    answerWith({ success: true, data: { html: '<a>x</a>', metadata: { statusCode: 200 } } }, 1000),
    answerWith({ success: true, data: { html: 'Gone', metadata: { statusCode: 404 } } }, 1000),
  ]);
  const read = (idempotencyKey: string) =>
    client.readWebPage({ url: 'https://noor.example/careers', idempotencyKey });

  await expect(read('a')).resolves.toMatchObject({ kind: 'found', value: '<a>x</a>' });
  await expect(read('b')).resolves.toMatchObject({ kind: 'not_found' });
  expect(requests[0]?.headers.get('X-Treg-Route-Max-Cost')).toBe('0.002000');
  await expect(requests[0]?.json()).resolves.toEqual({
    url: 'https://noor.example/careers',
    formats: ['html'],
    onlyMainContent: false,
  });
});

test('the sample careers pages gain one job a week', async () => {
  let week = 0;
  const start = Date.parse('2026-12-28T00:00:00Z');
  const read = createSampleCareersReader(() => new Date(start + week * 7 * 86_400_000));
  const readAll = async () => {
    const answers = await Promise.all(
      sampleStores.slice(0, 20).map(({ domain }) => read({ domain, url: null })),
    );
    return answers.flatMap((answer) =>
      answer.state === 'read' ? [answer.jobs.map(({ link }) => link)] : [],
    );
  };
  const before = await readAll();
  week = 1;
  const after = await readAll();
  expect(before.length).toBeGreaterThan(5);
  expect(
    after.map((links, index) => links.filter((link) => !before[index]?.includes(link))),
  ).toEqual(after.map((links) => links.slice(0, 1)));
  await expect(read({ domain: 'unknown.example', url: null })).resolves.toEqual({
    state: 'no_page',
  });
});
