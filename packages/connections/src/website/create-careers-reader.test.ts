import { createServer } from 'node:http';
import type { SitePace } from '@swift-wing/shared';
import { afterAll, beforeEach, expect, test } from 'vitest';
import type { FindAddresses } from '../safe-address.ts';
import { createCareersReader } from './create-careers-reader.ts';
import { findCareersPages, findJobList, findJobs } from './find-jobs.ts';

type Answer = { status?: number; headers?: Record<string, string>; body: string };

const pages = new Map<string, Answer>();
const asked: string[] = [];
const server = createServer(({ headers, url = '' }, response) => {
  const [host = ''] = String(headers.host).split(':');
  asked.push(`${host}${url}`);
  const {
    body,
    headers: given = {},
    status = 200,
  } = pages.get(`${host}${url}`) ?? {
    ...{ body: '', status: 404 },
  };
  response.writeHead(status, given).end(body);
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
const port = typeof address === 'object' ? (address?.port ?? 0) : 0;

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  pages.clear();
  asked.length = 0;
});

const findAddresses: FindAddresses = (host) =>
  host.endsWith('.example') || host === 'noor.bamboohr.com'
    ? Promise.resolve([{ address: '127.0.0.1', family: 4 }])
    : Promise.reject(Object.assign(new Error('missing'), { code: 'ENOTFOUND' }));
const options = {
  ...{ userAgent: 'SwiftwingBot/1.0', now: () => new Date('2026-12-28T10:00:00Z') },
  ...{ allowsPrivate: true, findAddresses, timeoutMs: 3000 },
};
const readCareers = createCareersReader(options);
const host = `noor.example:${String(port)}`;
const origin = `http://${host}`;
const read = (url: string | null = null) => readCareers({ domain: host, url });
const publish = (path: string, body: string, answer: Partial<Answer> = {}) =>
  pages.set(`noor.example${path}`, { ...answer, body });

test('finds the careers page from the homepage and reads the titles of its jobs', async () => {
  publish('/', '<a href="/about">About</a><a class="x" href="/careers/">Careers</a>');
  publish(
    '/careers/',
    `<h2>Sales Manager wanted?</h2>
     <a href="/careers/senior-buyer"><h3>Senior Buyer</h3><p>Riyadh</p><span>Apply</span></a>
     <a href='/careers/senior-buyer/apply'>Apply now</a>
     <a href="/careers/teams/sales">Sales team</a>
     <a href="https://jobs.lever.co/noor/11111111-2222-4333-8444-555555555555"><span>Cook</span>
       <span>Jeddah</span></a>
     <a href="/blog/how-we-work">How we work</a>`,
  );
  expect(await read()).toEqual({
    state: 'read',
    url: `${origin}/careers/`,
    jobs: [
      { title: 'Senior Buyer', link: `${origin}/careers/senior-buyer` },
      { title: 'Cook', link: 'https://jobs.lever.co/noor/11111111-2222-4333-8444-555555555555' },
    ],
  });
  expect(asked).toEqual(['noor.example/robots.txt', 'noor.example/', 'noor.example/careers/']);
});

test('goes back to a page it knows, and looks for it again when it is gone', async () => {
  publish('/', '<a href="/jobs">Jobs</a>');
  publish('/jobs', '<a href="/jobs/1">Buyer</a>');
  publish('/careers', '<a href="/careers/2">Cook</a>');

  expect(await read(`${origin}/careers`)).toMatchObject({ jobs: [{ title: 'Cook' }] });
  expect(asked).toEqual(['noor.example/robots.txt', 'noor.example/careers']);
  pages.delete('noor.example/careers');
  expect(await read(`${origin}/careers`)).toMatchObject({
    ...{ url: `${origin}/jobs`, jobs: [{ title: 'Buyer' }] },
  });
});

test('follows a careers page to its list of jobs once', async () => {
  publish('/', '<a href="/careers">Join us</a>');
  publish('/careers', '<a href="/open-positions">View open positions</a>');
  publish('/open-positions', '<a href="/open-positions/buyer">Buyer</a>');
  expect(await read()).toMatchObject({
    ...{ state: 'read', url: `${origin}/open-positions`, jobs: [{ title: 'Buyer' }] },
  });
});

test('reads the own page first, and a job board of the homepage when that has no jobs', async () => {
  const board = `http://noor.bamboohr.com:${String(port)}/careers`;
  publish('/', `<a href="/careers">Careers</a><a href="${board}">Roles</a>`);
  publish('/careers', '<a href="/careers/1">Buyer</a>');
  pages.set('noor.bamboohr.com/careers', { body: '<a href="/careers/31">Cook</a>' });
  expect(await read()).toMatchObject({ jobs: [{ title: 'Buyer' }] });
  expect(asked).not.toContain('noor.bamboohr.com/careers');

  publish('/careers', '<p>Life at Noor</p>');
  expect(await read()).toMatchObject({ state: 'read', url: board, jobs: [{ title: 'Cook' }] });
  pages.delete('noor.example/careers');
  expect(await read()).toMatchObject({ state: 'read', url: board, jobs: [{ title: 'Cook' }] });
  pages.delete('noor.bamboohr.com/careers');
  publish('/careers', '<p>Life at Noor</p>');
  expect(await read()).toEqual({ state: 'read', url: `${origin}/careers`, jobs: [] });
});

test('says when a page has no jobs, and when there is no careers page', async () => {
  publish('/', '<a href="/careers">Careers</a>');
  publish('/careers', '<div id="root"></div>');
  expect(await read()).toEqual({ state: 'read', url: `${origin}/careers`, jobs: [] });
  publish('/', '<a href="/about">About</a>');
  expect(await read()).toEqual({ state: 'no_page' });
});

test('follows the robots file for each address', async () => {
  publish('/robots.txt', 'User-agent: *\nDisallow: /careers');
  publish('/', '<a href="/careers">Careers</a>');
  publish('/careers', '<a href="/careers/1">Buyer</a>');
  expect(await read()).toEqual({ state: 'unreadable' });
  expect(asked).not.toContain('noor.example/careers');
});

test('follows the robots file of an address it is sent to', async () => {
  publish('/robots.txt', 'User-agent: *\nDisallow: /private');
  publish('/', '<a href="/careers">Careers</a>');
  publish('/careers', '', { status: 302, headers: { location: '/private/jobs' } });
  publish('/private/jobs', '<a href="/private/jobs/1">Buyer</a>');
  expect(await read()).toEqual({ state: 'unreadable' });
  expect(asked).toEqual(['noor.example/robots.txt', 'noor.example/', 'noor.example/careers']);
});

test('asks for the robots file of another host before it goes there', async () => {
  const target = `http://www.noor.example:${String(port)}`;
  publish('/', '', { status: 301, headers: { location: `${target}/` } });
  pages.set('www.noor.example/robots.txt', { body: 'User-agent: *\nDisallow: /' });
  pages.set('www.noor.example/', { body: '<a href="/careers">Careers</a>' });
  expect(await read()).toEqual({ state: 'unreadable' });
  expect(asked).toEqual([
    'noor.example/robots.txt',
    'noor.example/',
    'www.noor.example/robots.txt',
  ]);
});

test('reads a robots file once when two hosts share it', async () => {
  const target = `http://www.noor.example:${String(port)}`;
  for (const path of ['/robots.txt', '/']) {
    publish(path, '', { status: 301, headers: { location: `${target}${path}` } });
  }
  pages.set('www.noor.example/robots.txt', { body: 'User-agent: *\nAllow: /' });
  pages.set('www.noor.example/', { body: '<p>Noor</p>' });
  expect(await read()).toEqual({ state: 'no_page' });
  expect(asked).toEqual([
    'noor.example/robots.txt',
    'www.noor.example/robots.txt',
    'noor.example/',
    'www.noor.example/',
  ]);
});

test.each([
  [
    'a website that is gone',
    () => {
      pages.clear();
    },
  ],
  ['a check for robots', () => publish('/', '<title>Just a moment...</title>')],
  ['an error', () => publish('/', 'x', { status: 500 })],
])('calls %s unreadable', async (_, prepare) => {
  prepare();
  expect(await read()).toEqual({ state: 'unreadable' });
});

test('leaves the website of somebody else alone', async () => {
  publish('/', '<a href="/careers">Careers</a>');
  publish('/careers', '', { status: 302, headers: { location: `http://other.example:${port}/` } });
  pages.set('other.example/', { body: '<a href="/jobs/1">Buyer</a>' });
  expect(await read()).toEqual({ state: 'unreadable' });
});

test('waits when a website asks to slow down', async () => {
  const calls: string[] = [];
  const reader = createCareersReader({
    ...options,
    pace: {
      claim: () => Promise.resolve({ isMine: true }),
      noteRefusal: () => Promise.resolve({ isWholeNetwork: false }),
      noteAnswer: () => Promise.resolve(),
      notePause: (network, retryAfterMs) => {
        calls.push(`${network} ${String(retryAfterMs)}`);
        return Promise.resolve({ waitMs: 60_000, hasAnsweredOthers: false });
      },
    },
  });
  publish('/', '', { status: 429, headers: { 'retry-after': '60' } });
  expect(await reader({ domain: host, url: null })).toEqual({ state: 'waiting', waitMs: 60_000 });
  expect(calls).toEqual(['127.0.0.1 60000']);
});

test.each([
  [
    '<a href="/ar/%D9%88%D8%B8%D8%A7%D8%A6%D9%81">الوظائف</a>',
    ['https://noor.example/ar/%D9%88%D8%B8%D8%A7%D8%A6%D9%81'],
  ],
  ['<a href="/p/12">التوظيف</a>', ['https://noor.example/p/12']],
  ['<a href="/p/13">انضم إلينا</a>', ['https://noor.example/p/13']],
  ['<a href="/join-us.html">Team</a>', ['https://noor.example/join-us.html']],
  ['<a href="/blog/jobs/careers">x</a><a href="/careers">y</a>', ['https://noor.example/careers']],
  [
    '<a href="https://noor.zohorecruit.com/jobs/Careers">Roles</a><a href="/careers">y</a>',
    ['https://noor.example/careers', 'https://noor.zohorecruit.com/jobs/Careers'],
  ],
  ['<a href="https://www.linkedin.com/company/noor/jobs">Jobs</a>', []],
  ['<a href="mailto:jobs@noor.example">Jobs</a>', []],
  ['<a href="/services/job-costing">Job costing</a>', []],
])('chooses the careers links of %j', (html, links) => {
  expect(findCareersPages(html, 'https://noor.example/', 'noor.example')).toEqual(links);
});

test.each([
  'https://www.bamboohr.com/',
  'https://help.bamboohr.com/careers',
  'https://www.workable.com/',
  'https://help.workable.com/hc',
  'https://jobs.workable.com/view/5sKd/buyer',
  'https://apply.workable.com/',
  'https://www.teamtailor.com/en/',
  'https://www.zohorecruit.com/',
  'https://support.recruitee.com/en/',
  'https://boards.greenhouse.io/',
  'https://jobs.lever.co/',
])('never takes the website of a vendor for the job board of a company: %s', (link) => {
  const html = `<a href="/careers">Careers</a><a href="${link}">Powered by</a>`;
  const own = 'https://noor.example/careers';
  expect(findCareersPages(html, 'https://noor.example/', 'noor.example')).toEqual([own]);
  expect(findJobList(html, own, 'noor.example')).toBeUndefined();
  expect(findJobs(html, own)).toEqual([]);
});

test.each([
  'https://boards.greenhouse.io/noor/jobs/4021',
  'https://job-boards.eu.greenhouse.io/noor/jobs/4021?gh_src=x',
  'https://jobs.ashbyhq.com/noor/11111111-2222-4333-8444-555555555555',
  'https://apply.workable.com/noor/j/0A1B2C3D4E/',
  'https://noor.teamtailor.com/jobs/512-buyer',
  'https://noor.bamboohr.com/careers/31',
  'https://noor.zohorecruit.com/jobs/Careers/5231000001/Buyer',
  'https://noor.example/work?gh_jid=4021',
])('knows the job board address %s', (link) => {
  const html = `<a href="${link}">Buyer</a>`;
  expect(findJobs(html, 'https://noor.example/careers')).toEqual([{ title: 'Buyer', link }]);
});

test.each([
  '<h3>Buyer</h3><p>We look for a buyer</p>',
  '<a href="/careers">Buyer</a>',
  '<a href="/about/buyer">Buyer</a>',
  '<a href="https://boards.greenhouse.io/noor">Buyer</a>',
  '<a href="/careers/page/2">2 more</a>',
  '<a href="/careers/buyer">تقدم الآن</a>',
  '<a href="/careers/buyer"><img src="x.png"></a>',
  '<a href="//[bad/careers/x">Buyer</a>',
])('takes nothing else for a job: %j', (html) => {
  expect(findJobs(html, 'https://noor.example/careers')).toEqual([]);
});

test('reads a hostile page in time', () => {
  const html = `${'<a '.repeat(200_000)}${'<a href="/careers/x"><h1>'.repeat(20_000)}`;
  const startedAt = Date.now();
  findJobs(html, 'https://noor.example/careers');
  expect(Date.now() - startedAt).toBeLessThan(3000);
});

test('takes a website that guards itself for a refusal, not for an answer', async () => {
  publish('/', '', { status: 403, headers: { 'cf-mitigated': 'challenge' } });
  const notes: string[] = [];
  const pace: SitePace = {
    claim: () => Promise.resolve({ isMine: true }),
    noteAnswer: () => Promise.resolve(void notes.push('answer')),
    notePause: () => {
      notes.push('pause');
      return Promise.resolve({ waitMs: 180_000, hasAnsweredOthers: true });
    },
    noteRefusal: () => {
      notes.push('refusal');
      return Promise.resolve({ isWholeNetwork: true });
    },
  };
  expect(await createCareersReader({ ...options, pace })({ domain: host, url: null })).toEqual({
    state: 'waiting',
    waitMs: 180_000,
  });
  expect(notes).toEqual(['refusal', 'pause']);
});
