import { expect, test } from 'vitest';
import { newsSearch, openFundingWorker, roundSearch } from '../../tests/funding-world.ts';
import { openDatabase } from '../../tests/open-lists.ts';
import { dayMs, hourMs } from '../../tests/source-world.ts';

const database = await openDatabase();
const minuteMs = 60_000;
const headline = 'Sarwa raises $25M Series B to grow in the Gulf';

function readQueries(worker: ReturnType<typeof openFundingWorker>) {
  return worker.questions(newsSearch).map(({ query }) => String(query));
}

test('a round in the news that the second source confirms is one signal for each who watches', async () => {
  const domain = 'sarwa.example';
  const worker = openFundingWorker(database);
  const lists = [
    await worker.watch({ companies: [{ domain }] }),
    await worker.watch({ companies: [{ domain }], amountFrom: 10_000_000 }),
    await worker.watch({ companies: [{ domain }], amountFrom: 100_000_000 }),
  ];
  worker.answerNews();
  await Promise.all([worker.searchAfter(minuteMs), worker.searchAfter(minuteMs)]);
  await worker.checkAfter(6 * dayMs);
  expect(worker.questions(newsSearch)).toEqual([
    {
      query: '"Sarwa" (raises OR funding OR "Series A" OR "Series B" OR seed) when:30d',
      ...{ country: 'us', lang: 'en', limit: 50 },
    },
  ]);

  const published = 5 * dayMs;
  worker.answerNews(
    worker.news(published, headline),
    worker.news(published + hourMs, 'Mubadala leads $25M round in Sarwa'),
    worker.news(published + hourMs, 'Sarwa opens a new office in Riyadh'),
  );
  worker.answerRounds(
    domain,
    { id: 'old', happenedAfter: -400 * dayMs, foundAfter: published, amount: 15_000_000 },
    { id: 'new', happenedAfter: published },
  );
  await worker.checkAfter(7 * dayMs + hourMs);
  await worker.checkAfter(7 * dayMs + 2 * hourMs);
  expect(readQueries(worker).map((query) => query.split(' ').at(-1))).toEqual([
    'when:30d',
    'when:8d',
  ]);
  expect(worker.questions(roundSearch)).toEqual([{ company_id_or_domain: domain, limit: '1000' }]);
  const signal = {
    ...{ source: 'news', held: null },
    facts: {
      ...{ kind: 'funding_raised', round: 'Series B', amount: 25_000_000 },
      ...{ investors: ['Mubadala'], link: 'https://press.example/sarwa-raises' },
      announcedOn: worker.dateAfter(published).toISOString().slice(0, 10),
    },
  };
  const [any, some, large] = lists;
  expect(await any?.()).toEqual([signal]);
  expect(await some?.()).toEqual([signal]);
  expect(await large?.()).toEqual([]);
  expect(worker.signals).toEqual(['automation-dispatcher']);
  expect(worker.logged).toEqual([]);
});

test('looks in the Arabic news too for a company in an Arab country', async () => {
  const domain = 'tamara.example';
  const worker = openFundingWorker(database);
  const listHits = await worker.watch({
    companies: [{ domain, name: 'تمارا', country: 'Saudi Arabia' }],
  });
  worker.answerNews();
  worker.answerNews(worker.news(hourMs, 'تمارا تجمع 25 مليون دولار في جولة تمويل'));
  worker.answerRounds(domain, { happenedAfter: hourMs });
  await worker.checkAfter(2 * hourMs);
  expect(worker.questions(newsSearch)).toMatchObject([
    { country: 'us', lang: 'en' },
    { country: 'sa', lang: 'ar' },
  ]);
  expect(readQueries(worker)[1]).toContain('("تمارا" OR "tamara")');
  expect(await listHits()).toMatchObject([{ facts: { round: 'Series B' } }]);
});

test('does not pay for the Arabic news when the English news failed', async () => {
  const domain = 'half.example';
  const worker = openFundingWorker(database);
  await worker.watch({ companies: [{ domain, country: 'Saudi Arabia' }] });
  worker.treg.script(newsSearch, [{ kind: 'provider', status: 500, body: {}, costMicros: 0 }]);
  await worker.searchAfter(minuteMs);
  expect(worker.questions(newsSearch)).toMatchObject([{ lang: 'en' }]);
  await worker.searchAfter(2 * hourMs);
  expect(worker.questions(newsSearch).map(({ lang }) => lang)).toEqual(['en', 'en', 'ar']);
});

test('finds the news of a company that the list calls by its legal name', async () => {
  const domain = 'ziina.example';
  const worker = openFundingWorker(database);
  const listHits = await worker.watch({
    companies: [{ domain, name: 'Ziina Payment Services (Dubai) FZ-LLC' }],
  });
  worker.answerNews(
    worker.news(hourMs, "UAE's Ziina raises $25 million in Series B funding round"),
  );
  worker.answerRounds(domain, { happenedAfter: hourMs });
  await worker.checkAfter(2 * hourMs);
  expect(readQueries(worker)[0]).toContain('("Ziina Payment Services" OR "ziina")');
  expect(await listHits()).toHaveLength(1);
});

test('news alone is no signal, and the second source is asked once more after three days', async () => {
  const domain = 'quiet.example';
  const worker = openFundingWorker(database);
  const listHits = await worker.watch({ companies: [{ domain }] });
  worker.answerNews(worker.news(hourMs, headline));
  worker.answerRounds(domain, { happenedAfter: -200 * dayMs, foundAfter: hourMs });
  await worker.checkAfter(2 * hourMs);
  await worker.confirmAfter(3 * dayMs);
  expect(worker.questions(roundSearch)).toHaveLength(1);

  worker.answerRounds(domain, { happenedAfter: hourMs, amount: null });
  await worker.confirmAfter(3 * dayMs + 3 * hourMs);
  expect(await listHits()).toMatchObject([{ facts: { amount: null } }]);
  expect(worker.questions(roundSearch)).toHaveLength(2);
});

test('gives up after the second question without an answer', async () => {
  const domain = 'rumour.example';
  const worker = openFundingWorker(database);
  const listHits = await worker.watch({ companies: [{ domain }] });
  const missing = { kind: 'provider' as const, status: 404, body: {}, costMicros: 40_000 };
  worker.treg.script(roundSearch, [missing, missing]);
  worker.answerNews(worker.news(hourMs, headline));
  await worker.checkAfter(2 * hourMs);
  await worker.confirmAfter(4 * dayMs);
  await worker.confirmAfter(8 * dayMs);
  expect(worker.questions(roundSearch)).toHaveLength(2);
  expect(await listHits()).toEqual([]);
});

test('never asks about news from before the signal was on', async () => {
  const domain = 'before.example';
  const worker = openFundingWorker(database);
  const listHits = await worker.watch({ companies: [{ domain }] });
  worker.answerNews(worker.news(-3 * dayMs, headline));
  await worker.checkAfter(hourMs);
  worker.answerNews(worker.news(2 * dayMs, 'Sarwa raised $25 million, here is why it matters'));
  await worker.checkAfter(8 * dayMs);
  expect(worker.questions(roundSearch)).toEqual([]);
  expect(await listHits()).toEqual([]);
});

test('a late article with the amount does not make an old round new', async () => {
  const domain = 'late.example';
  const worker = openFundingWorker(database);
  const listHits = await worker.watch({ companies: [{ domain }] });
  const first = -5 * dayMs;
  worker.answerNews(worker.news(first, 'Sarwa raises Series B funding round led by Mubadala'));
  await worker.checkAfter(hourMs);
  expect(worker.questions(roundSearch)).toEqual([]);

  worker.answerNews(worker.news(5 * dayMs, headline));
  worker.answerRounds(domain, { happenedAfter: first });
  await worker.checkAfter(8 * dayMs);
  await worker.confirmAfter(12 * dayMs);
  expect(worker.questions(roundSearch)).toHaveLength(1);
  expect(await listHits()).toEqual([]);
});

test('does not pay for a round that no signal could take', async () => {
  const domain = 'full.example';
  const worker = openFundingWorker(database);
  await worker.watch({ companies: [{ domain }], amountFrom: 100_000_000 });
  worker.answerNews(worker.news(hourMs, headline));
  await worker.checkAfter(2 * hourMs);
  expect(worker.questions(roundSearch)).toEqual([]);

  const listHits = await worker.watch({ companies: [{ domain }] });
  expect(await listHits()).toEqual([]);
  await worker.confirmAfter(2 * dayMs);
  expect(worker.questions(roundSearch)).toHaveLength(1);
});

test.each([
  ['fills its month', 'waits.example', { monthlyLimitMicros: 10_000 }],
  ['makes its company rest', 'rests.example', { restDays: 30 }],
])('does not pay for a round while one that waits for HubSpot %s', async (_, domain, rules) => {
  const worker = openFundingWorker(database);
  const listHits = await worker.watch({
    ...{ companies: [{ domain }], leaveOutCustomers: true, ...rules },
  });
  worker.answerNews(worker.news(hourMs, headline));
  worker.answerRounds(domain, { happenedAfter: hourMs });
  await worker.checkAfter(2 * hourMs);
  expect(await listHits()).toMatchObject([{ held: 'waiting_for_hubspot' }]);

  worker.answerNews(worker.news(7 * dayMs, 'Sarwa raises $90 million in Series C'));
  await worker.checkAfter(8 * dayMs);
  expect(worker.questions(roundSearch)).toHaveLength(1);
});

test('comes back within hours when a source fails, and asks again under a new key', async () => {
  const domain = 'broken.example';
  const worker = openFundingWorker(database);
  const listHits = await worker.watch({ companies: [{ domain }] });
  const broken = { kind: 'provider' as const, status: 500, body: {}, costMicros: 0 };
  worker.treg.script(newsSearch, [broken]);
  worker.answerNews(worker.news(hourMs, headline));
  await worker.searchAfter(2 * hourMs);
  await worker.searchAfter(2 * hourMs + minuteMs);
  expect(worker.questions(newsSearch)).toHaveLength(1);
  await worker.searchAfter(4 * hourMs);
  expect(worker.questions(newsSearch)).toHaveLength(2);

  worker.treg.script(roundSearch, [broken]);
  worker.answerRounds(domain, { happenedAfter: hourMs });
  await worker.confirmAfter(4 * hourMs);
  await worker.confirmAfter(4 * hourMs + minuteMs);
  expect(await listHits()).toEqual([]);
  await worker.confirmAfter(6 * hourMs);
  expect(await listHits()).toHaveLength(1);
  const keys = worker.treg.calls.flatMap(({ endpointId, key }) =>
    endpointId === roundSearch ? [key] : [],
  );
  expect(new Set(keys).size).toBe(2);
});

test('asks under the same key when an answer was lost', async () => {
  const domain = 'lost.example';
  const worker = openFundingWorker(database);
  await worker.watch({ companies: [{ domain }] });
  worker.answerNews(worker.news(hourMs, headline));
  worker.treg.script(roundSearch, [{ kind: 'answer_then_drop' }]);
  await worker.checkAfter(2 * hourMs);
  const keys = worker.treg.calls.flatMap(({ endpointId, key }) =>
    endpointId === roundSearch ? [key] : [],
  );
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(1);
});

test('goes on the next day when our limit is reached', async () => {
  const domain = 'limit.example';
  const poor = openFundingWorker(database, { signalDailyLimitMicros: 30_000 });
  const listHits = await poor.watch({ companies: [{ domain }] });
  const later = 20 * dayMs;
  poor.answerNews(poor.news(later, headline));
  await poor.checkAfter(later + hourMs);
  expect(poor.questions(newsSearch)).toHaveLength(1);
  expect(poor.questions(roundSearch)).toEqual([]);

  const generous = openFundingWorker(database);
  generous.answerRounds(domain, { happenedAfter: later });
  await generous.confirmAfter(later + dayMs + 2 * hourMs);
  expect(await listHits()).toHaveLength(1);
});
