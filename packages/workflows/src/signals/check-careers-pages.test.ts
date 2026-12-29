import { expect, test } from 'vitest';
import { jobCount, openHiringWorker, pageReader } from '../../tests/hiring-world.ts';
import { openDatabase } from '../../tests/open-lists.ts';
import { answerWith, dayMs, hourMs } from '../../tests/source-world.ts';

const database = await openDatabase();
const minuteMs = 60_000;

function describePage(domain: string, titles: readonly string[]) {
  const url = `https://${domain}/careers`;
  const jobs = titles.map((title) => ({ title, link: `${url}/${title.toLowerCase()}` }));
  return { state: 'read' as const, url, jobs };
}

test('looks once a week at a company the source does not know, for all workspaces', async () => {
  const domain = 'small.example';
  const worker = openHiringWorker(database);
  const lists = [
    await worker.watch({ domains: [domain] }),
    await worker.watch({ domains: [domain] }),
  ];
  worker.careers.set(domain, describePage(domain, ['Buyer']));
  await Promise.all([worker.lookAfter(minuteMs), worker.lookAfter(minuteMs)]);
  worker.careers.set(domain, describePage(domain, ['Buyer', 'Junior Buyer', 'Cook']));
  await worker.lookAfter(6 * dayMs);
  expect(worker.visited).toEqual([domain]);

  await worker.lookAfter(7 * dayMs + hourMs);
  await worker.lookAfter(7 * dayMs + 2 * hourMs);
  expect(worker.visited).toEqual([domain, domain]);
  for (const listHits of lists) {
    expect(await listHits()).toMatchObject([
      {
        facts: {
          title: 'Junior Buyer',
          place: '',
          link: 'https://small.example/careers/junior buyer',
        },
        ...{ source: 'job_post', held: null },
      },
    ]);
  }
  expect(worker.questions(jobCount)).toEqual([{ company_domains: [domain], limit: 0 }]);
  expect(worker.signals).toEqual(['automation-dispatcher']);
  expect(worker.logged).toEqual([]);
});

test('never looks at the page of a company the source knows, and asks again after a month', async () => {
  const domain = 'known.example';
  const worker = openHiringWorker(database);
  await worker.watch({ domains: [domain] });
  worker.treg.script(jobCount, [answerWith({ cost: 4 }), answerWith({ cost: 0 })]);
  const askedFor = () =>
    worker
      .questions(jobCount)
      .filter(({ company_domains }) => JSON.stringify(company_domains).includes(domain));
  await worker.lookAfter(minuteMs);
  await worker.lookAfter(29 * dayMs);
  expect(askedFor()).toHaveLength(1);
  expect(worker.visited).not.toContain(domain);
  await worker.lookAfter(31 * dayMs);
  expect(askedFor()).toHaveLength(2);
});

test('pays for a page only when our own reading finds no jobs on it', async () => {
  const domain = 'script.example';
  const worker = openHiringWorker(database);
  const listHits = await worker.watch({ domains: [domain] });
  const { url } = describePage(domain, []);
  worker.careers.set(domain, { state: 'read', url, jobs: [] });
  const html = (titles: string[]) =>
    answerWith(
      {
        data: { html: titles.map((title) => `<a href="/careers/${title}">${title}</a>`).join('') },
      },
      1000,
    );
  worker.treg.script(pageReader, [
    html(['Cook']),
    { kind: 'provider', status: 500, body: {}, costMicros: 0 },
    html(['Cook', 'Buyer']),
  ]);
  await worker.lookAfter(minuteMs);
  await worker.lookAfter(8 * dayMs);
  expect(await listHits()).toEqual([]);
  await worker.lookAfter(9 * dayMs + minuteMs);
  expect(await listHits()).toMatchObject([{ facts: { title: 'Buyer' } }]);
  expect(worker.questions(pageReader)).toHaveLength(3);

  worker.careers.set(domain, { state: 'unreadable' });
  await worker.lookAfter(17 * dayMs);
  expect(worker.questions(pageReader)).toHaveLength(3);
});

test('asks the source about a long list in its pace', async () => {
  const worker = openHiringWorker(database);
  const domains = Array.from({ length: 60 }, (_, index) => `long${String(index)}.example`);
  await worker.watch({ domains });
  const askedAbout = () =>
    new Set(worker.questions(jobCount).map((question) => JSON.stringify(question))).size;
  await worker.lookAfter(minuteMs);
  expect(askedAbout()).toBeLessThan(60);
  await worker.lookAfter(2 * minuteMs);
  expect(askedAbout()).toBe(60);
});

test('waits a week when a page is not there for the source either', async () => {
  const domain = 'blocked.example';
  const worker = openHiringWorker(database);
  await worker.watch({ domains: [domain] });
  worker.careers.set(domain, { state: 'read', url: `https://${domain}/careers`, jobs: [] });
  worker.treg.script(pageReader, [
    answerWith({ data: { html: 'x', metadata: { statusCode: 403 } } }, 1000),
  ]);
  await worker.lookAfter(minuteMs);
  await worker.lookAfter(6 * dayMs);
  expect(worker.questions(pageReader)).toHaveLength(1);
  await worker.lookAfter(8 * dayMs);
  expect(worker.questions(pageReader)).toHaveLength(2);
});

test('waits a week after it paid for an answer nobody can read', async () => {
  const domain = 'garbled.example';
  const worker = openHiringWorker(database);
  await worker.watch({ domains: [domain] });
  worker.careers.set(domain, { state: 'read', url: `https://${domain}/careers`, jobs: [] });
  const asked = () =>
    worker.questions(pageReader).filter(({ url }) => String(url).includes(domain));
  worker.treg.script(pageReader, [answerWith({ data: 'x' }, 1000)]);
  await worker.lookAfter(minuteMs);
  await worker.lookAfter(6 * dayMs);
  expect(asked()).toHaveLength(1);
  await worker.lookAfter(8 * dayMs);
  expect(asked()).toHaveLength(2);
});

test('comes back when a website asks for time or the source gives no answer', async () => {
  const domain = 'slow.example';
  const worker = openHiringWorker(database);
  await worker.watch({ domains: [domain] });
  const visits = () => worker.visited.filter((visited) => visited === domain).length;
  worker.treg.script(jobCount, [{ kind: 'provider', status: 500, body: {}, costMicros: 0 }]);
  worker.careers.set(domain, { state: 'waiting', waitMs: 5 * minuteMs });
  await worker.lookAfter(minuteMs);
  expect(visits()).toBe(0);
  await worker.lookAfter(2 * hourMs);
  expect(visits()).toBe(1);
  await worker.lookAfter(2 * hourMs + 4 * minuteMs);
  expect(visits()).toBe(1);
  await worker.lookAfter(2 * hourMs + 6 * minuteMs);
  expect(visits()).toBe(2);
});
