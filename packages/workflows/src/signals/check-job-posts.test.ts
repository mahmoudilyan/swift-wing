import { expect, test } from 'vitest';
import { createAreaContext } from '../../tests/area-context.ts';
import { jobSearch, openHiringWorker } from '../../tests/hiring-world.ts';
import { openDatabase } from '../../tests/open-lists.ts';
import { dayMs, hourMs } from '../../tests/source-world.ts';
import { createSignalsActivities } from '../areas/signals-activities.ts';

const database = await openDatabase();
const minuteMs = 60_000;

test('counts a new post once, however many places and boards it is on', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: ['noor.example', 'oud.example'] });
  const at = 3 * hourMs;
  const day = worker.job(at).date_posted;
  worker.answerJobs([
    worker.job(at),
    worker.job(at, { location_raw: 'Jeddah' }),
    worker.job(at + minuteMs, { job_title: 'senior buyer', application_link: 'https://b.example' }),
    worker.job(at, { job_title: 'Painter' }),
    worker.job(at, { company_link: 'other.example', company_name: 'noor.example' }),
    worker.job(at, { job_title: 'Old buyer', date_posted: '2020-01-01' }),
  ]);
  await worker.checkAfter(dayMs);

  expect(await listHits()).toEqual([
    {
      facts: {
        ...{ kind: 'job_posted', title: 'Senior Buyer', place: 'Riyadh', publishedOn: day },
        link: 'https://jobs.example/1',
      },
      ...{ source: 'job_post', held: null },
    },
  ]);
  expect(worker.signals).toEqual(['automation-dispatcher']);
  expect(worker.logged).toEqual([]);
});

test('checks once a day, each time from where the last period ended', async () => {
  const worker = openHiringWorker(database);
  await worker.watch({ domains: ['noor.example'] });
  await worker.checkAfter(minuteMs);
  await worker.checkAfter(2 * hourMs);
  expect(worker.questions()).toEqual([]);

  await worker.checkAfter(4 * hourMs);
  await worker.checkAfter(5 * hourMs);
  await worker.checkAfter(27 * hourMs);
  expect(worker.questions()).toHaveLength(1);
  await worker.checkAfter(28 * hourMs);
  const [first, second, ...more] = worker.questions();
  expect(more).toEqual([]);
  expect(first).toMatchObject({ company_domains: ['noor.example'], job_titles: ['"Buyer"'] });
  expect(second?.['ingested_after']).toBe(first?.['ingested_before']);
});

test('looks in the title and in the text, and joins what both found', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: ['noor.example'], lookIn: 'post' });
  const both = worker.job(3 * hourMs, { description: 'A buyer' });
  worker.answerJobs([both]);
  worker.answerJobs([
    both,
    worker.job(3 * hourMs, { job_title: 'Planner', description: '<p>Works with our buyer</p>' }),
    worker.job(3 * hourMs, { job_title: 'Cook', description: 'Cooks' }),
  ]);
  await worker.checkAfter(dayMs);

  expect(worker.questions()).toMatchObject([
    { job_titles: ['"Buyer"'] },
    { keywords: ['"Buyer"'] },
  ]);
  const titles = (await listHits()).map(({ facts }) => facts.kind === 'job_posted' && facts.title);
  expect(titles.toSorted()).toEqual(['Planner', 'Senior Buyer']);
});

test('repeats a check that failed for the same period', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: ['noor.example'] });
  worker.treg.script(jobSearch, [{ kind: 'provider', status: 500, body: {}, costMicros: 0 }]);
  await worker.checkAfter(dayMs);
  await worker.checkAfter(dayMs + minuteMs);
  expect(worker.questions()).toHaveLength(1);

  worker.answerJobs([worker.job(3 * hourMs)]);
  await worker.checkAfter(dayMs + 11 * minuteMs);
  const [first, second] = worker.questions();
  expect(second).toEqual(first);
  expect(await listHits()).toHaveLength(1);
});

test('pays at most three times for a page that nobody can read, and then leaves it out', async () => {
  const worker = openHiringWorker(database);
  const domains = Array.from({ length: 120 }, (_, index) => `page${String(100 + index)}.example`);
  const listHits = await worker.watch({ domains, mostPerDay: 200 });
  worker.answerUnreadable(3);
  worker.answerJobs([worker.job(3 * hourMs, { company_link: 'page219.example' })]);
  for (let passed = 0; passed < dayMs; passed += 11 * minuteMs) {
    await worker.checkAfter(dayMs + passed);
  }
  const questions = worker.questions();
  expect(questions.map(({ limit }) => limit)).toEqual([100, 50, 25, 100]);
  expect(questions[3]?.['company_domains']).toHaveLength(20);
  expect(new Set(questions.map((question) => question['ingested_before'])).size).toBe(1);
  expect(await listHits()).toHaveLength(1);
  expect(worker.logged).toEqual([
    'The job posts of some companies could not be read, so the rest of their day is left out',
  ]);
});

test('reads a page in smaller parts when it was too large', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: ['noor.example'], mostPerDay: 200 });
  const description = 'x'.repeat(25_000);
  const jobs = Array.from({ length: 100 }, (_, index) =>
    worker.job(3 * hourMs, { job_title: `Buyer ${String(index)}`, description }),
  );
  worker.answerJobs(jobs);
  worker.answerJobs(jobs.slice(0, 50), 'next');
  worker.answerJobs(jobs.slice(50));
  await worker.checkAfter(dayMs);
  expect(await listHits()).toEqual([]);
  await worker.checkAfter(dayMs + 11 * minuteMs);
  expect(worker.questions().map(({ limit }) => limit)).toEqual([100, 50, 50]);
  expect(await listHits()).toHaveLength(50);
  expect(worker.logged).toEqual([]);
});

test('one post that cannot be saved does not hold back the others', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: ['noor.example'] });
  worker.answerJobs([
    worker.job(3 * hourMs, { first_ingested: '9999-12-31T23:59:59-14:00' }),
    worker.job(3 * hourMs, { job_title: 'Buyer &#xD800;' }),
  ]);
  await worker.checkAfter(dayMs);
  await worker.checkAfter(dayMs + 2 * hourMs);
  expect(worker.questions()).toHaveLength(1);
  expect(await listHits()).toMatchObject([{ facts: { title: 'Buyer' } }]);
  expect(worker.logged).toEqual(['A job post could not be saved, so it is left out']);
});

test('asks a page again under the same key when its answer was lost', async () => {
  const worker = openHiringWorker(database);
  await worker.watch({ domains: ['noor.example'] });
  worker.treg.script(jobSearch, [{ kind: 'answer_then_drop' }]);
  await worker.checkAfter(dayMs);
  const keys = worker.treg.calls.map(({ key }) => key);
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(1);
});

test('stops when no more fits today, and does not come back for the rest', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: ['noor.example'], mostPerDay: 2 });
  const jobs = ['Buyer A', 'Buyer B', 'Buyer C'].map((job_title) =>
    worker.job(3 * hourMs, { job_title }),
  );
  worker.answerJobs(jobs, 'next');
  await worker.checkAfter(dayMs);
  expect(worker.questions()).toMatchObject([{ limit: 3 }]);
  expect((await listHits()).map(({ held }) => held).toSorted()).toEqual([
    'daily_limit',
    null,
    null,
  ]);

  await worker.checkAfter(2 * dayMs + minuteMs);
  const [first, second] = worker.questions();
  expect(second?.['ingested_after']).toBe(first?.['ingested_before']);
  expect(second).not.toHaveProperty('cursor');
});

test('stops as soon as the day is full, also when only repeated posts are left', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: ['noor.example'], mostPerDay: 1 });
  const again = [worker.job(3 * hourMs), worker.job(3 * hourMs)];
  worker.answerJobs(again, 'next');
  worker.answerJobs(again, 'next');
  await worker.checkAfter(dayMs);
  await worker.checkAfter(dayMs + hourMs);
  expect(worker.questions()).toHaveLength(1);
  expect(await listHits()).toHaveLength(1);
  expect(worker.logged).toEqual([]);
});

test('buys no more posts while those that wait for HubSpot fill the day', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({
    ...{ domains: ['noor.example'], mostPerDay: 2, leaveOutCustomers: true },
  });
  const listJobs = (ms: number) =>
    ['Buyer A', 'Buyer B', 'Buyer C'].map((job_title) => worker.job(ms, { job_title }));
  worker.answerJobs(listJobs(3 * hourMs), 'next');
  await worker.checkAfter(dayMs);
  const readHolds = async () => (await listHits()).map(({ held }) => held).toSorted();
  const waiting = 'waiting_for_hubspot';
  expect(await readHolds()).toEqual([waiting, waiting, waiting]);

  worker.answerJobs(listJobs(8 * dayMs), 'next');
  await worker.checkAfter(2 * dayMs + minuteMs);
  await worker.checkAfter(3 * dayMs + 2 * minuteMs);
  expect(worker.questions()).toHaveLength(1);
  expect(worker.logged).toEqual([]);

  await worker.saveThatNobodyIsCustomer();
  expect(await readHolds()).toEqual(['daily_limit', null, null]);
  await worker.checkAfter(4 * dayMs + 3 * minuteMs);
  expect(worker.questions()).toHaveLength(2);
});

test('asks nothing about the next companies once the day is full', async () => {
  const worker = openHiringWorker(database);
  const domains = Array.from({ length: 130 }, (_, index) => `full${String(100 + index)}.example`);
  await worker.watch({ domains, mostPerDay: 1 });
  worker.answerJobs([worker.job(3 * hourMs, { company_link: 'full100.example' })]);
  await worker.checkAfter(dayMs);
  expect(worker.questions()).toHaveLength(1);
});

test('drops a company that began to rest, and never asks about no company', async () => {
  const worker = openHiringWorker(database);
  await worker.watch({ domains: ['noor.example', 'oud.example'], restDays: 7 });
  worker.answerJobs([worker.job(3 * hourMs)], 'next');
  worker.answerJobs([worker.job(4 * hourMs, { company_link: 'oud.example' })], 'next');
  await worker.checkAfter(dayMs);
  await worker.checkAfter(2 * dayMs + minuteMs);

  const questions = worker.questions();
  expect(questions.map((question) => question['company_domains'])).toEqual([
    ['noor.example', 'oud.example'],
    ['oud.example'],
  ]);
  expect(questions[1]?.['ingested_after']).toBe(worker.dateAfter(3 * hourMs).toISOString());
  expect(questions[1]).not.toHaveProperty('cursor');
});

test('follows the pages, and asks about at most 100 companies at once', async () => {
  const worker = openHiringWorker(database);
  const domains = Array.from({ length: 230 }, (_, index) => `shop${String(index)}.example`);
  await worker.watch({ domains });
  worker.answerJobs([worker.job(3 * hourMs)], 'next');
  await worker.checkAfter(dayMs);

  const questions = worker.questions();
  expect(questions).toHaveLength(4);
  expect(questions[1]).toEqual({ ...questions[0], cursor: 'next' });
  const asked = [questions[0], questions[2], questions[3]].flatMap(
    (question) => question?.['company_domains'],
  );
  expect(asked.toSorted()).toEqual(domains.toSorted());
});

test('gives up on a day with endless posts, and says so in the log', async () => {
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: ['noor.example'] });
  for (let page = 0; page < 20; page += 1) {
    worker.answerJobs(
      Array.from({ length: 100 }, () => worker.job(3 * hourMs)),
      'next',
    );
  }
  await worker.checkAfter(dayMs);
  expect(worker.questions()).toHaveLength(10);
  expect(await listHits()).toHaveLength(1);
  expect(worker.logged).toEqual([
    'A signal matches too many job posts, so the rest of its day is left out',
  ]);
  await worker.checkAfter(dayMs + hourMs);
  expect(worker.questions()).toHaveLength(10);
});

test('counts every post that was paid, also those it cannot read', async () => {
  const worker = openHiringWorker(database);
  await worker.watch({ domains: ['noor.example'] });
  const jobs = Array.from({ length: 51 }, () => worker.job(3 * hourMs, { application_link: '' }));
  for (let page = 0; page < 40; page += 1) {
    worker.answerJobs(jobs, 'next');
  }
  await worker.checkAfter(dayMs);
  expect(worker.questions()).toHaveLength(20);
  expect(worker.logged).toEqual([
    'A signal matches too many job posts, so the rest of its day is left out',
  ]);
});

test('goes on with the same period on the next day when our limit is reached', async () => {
  const worker = openHiringWorker(database, { signalDailyLimitMicros: 60_000 });
  const listHits = await worker.watch({ domains: ['noor.example'] });
  await worker.checkAfter(dayMs);
  expect(worker.questions()).toEqual([]);

  const generous = openHiringWorker(database);
  generous.answerJobs([generous.job(3 * hourMs)]);
  await generous.checkAfter(2 * dayMs + hourMs);
  expect(await listHits()).toHaveLength(1);
});

test('reads only the last week after a long stop', async () => {
  const worker = openHiringWorker(database);
  await worker.watch({ domains: ['noor.example'] });
  await worker.checkAfter(4 * hourMs);
  await worker.checkAfter(40 * dayMs);
  const period = worker.questions().at(-1);
  expect(
    Date.parse(String(period?.['ingested_before'])) -
      Date.parse(String(period?.['ingested_after'])),
  ).toBe(7 * dayMs);
});

test('checks nothing without a data source', () => {
  const { maintenance } = createSignalsActivities(createAreaContext());
  const jobs = Object.keys(maintenance ?? {});
  expect(jobs).toContain('checkWebsites');
  for (const job of ['checkJobPosts', 'checkCareersPages', 'checkFundingNews', 'confirmFunding']) {
    expect(jobs).not.toContain(job);
  }
});
