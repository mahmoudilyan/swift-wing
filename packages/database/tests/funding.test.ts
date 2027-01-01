import { randomUUID } from 'node:crypto';
import type { DatedRound } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { afterEach, expect, test } from 'vitest';
import {
  claimFundingCompanies,
  claimFundingStories,
  deliverNextRound,
  indexWorkspaceChanges,
  listWatchingSignals,
  purgeFunding,
  releaseFundingCompany,
  releaseFundingStory,
  saveFundingNews,
  saveStoryAnswer,
  seedFundingCompanies,
} from '../src/index.ts';
import {
  fundingCompanies,
  fundingRounds,
  fundingStories,
  signalHits,
  trackedSignals,
} from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSignal } from './signal-fixture.ts';
import { after, dayMs, inMinutes, start } from './signal-world.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const domain = 'sarwa.example';
const weekMs = 7 * dayMs;
const sarwa = { company: 'Sarwa', company_domain: domain, country: 'United Arab Emirates' };

afterEach(async () => {
  await database.delete(trackedSignals);
  await database.delete(fundingCompanies);
});

async function watch(
  amountFrom: number | null = null,
  { enabledSince = start, leads = [sarwa] }: { enabledSince?: Date; leads?: TestLead[] } = {},
) {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, {
    ...{ workspaceId, leads, fields: ['company', 'company_domain', 'country'] },
  });
  await indexWorkspaceChanges(database, { workspaceId });
  return createSignal(database, {
    ...{ workspaceId, sheetId, name: 'Raised', createdBy: 'user_1', enabledSince },
    ...{ kind: 'funding_raised', monthlyLimitMicros: 100_000, restDays: 0 },
    settings: { kind: 'funding_raised', sheetId, amountFrom },
  });
}

async function claim(at: Date, signalIds: string[]) {
  const claimId = randomUUID();
  await seedFundingCompanies(database, { at, signalIds });
  const until = new Date(at.getTime() + 60_000);
  const companies = await claimFundingCompanies(database, {
    ...{ at, until, limit: 5, claimId, signalIds },
  });
  return { claimId, companies };
}

type News = { at: Date; amounts?: number[]; title?: string };

async function readNews(at: Date, signalIds: string[], news: readonly News[]) {
  const { claimId } = await claim(at, signalIds);
  const isSaved = await saveFundingNews(database, {
    ...{ claimId, domain, at, nextCheckAt: new Date(at.getTime() + weekMs) },
    articles: news.map(({ amounts = [], at: publishedAt, title = 'Sarwa raises $25M' }) => ({
      ...{ title, link: `https://news.example/${String(publishedAt.getTime())}` },
      ...{ publishedAt, amounts },
    })),
  });
  expect(isSaved).toBe(true);
}

async function claimStories(at: Date, signalIds: string[]) {
  const claimId = randomUUID();
  const stories = await claimFundingStories(database, {
    ...{ at, until: new Date(at.getTime() + 60_000), limit: 5, claimId, signalIds },
    publishedAfter: new Date(at.getTime() - 30 * dayMs),
  });
  return { claimId, stories };
}

const seriesB: DatedRound = {
  ...{ id: 'round-1', round: 'Series B', amount: 25_000_000, happenedOn: '2026-12-29' },
  ...{ foundAt: after(2 * dayMs), investors: ['Mubadala'], link: 'https://press.example/sarwa' },
};

async function answer(
  at: Date,
  signalIds: string[],
  round: DatedRound | null,
  nextAskAt: Date | null = null,
) {
  const { claimId, stories } = await claimStories(at, signalIds);
  const { id: storyId } = takeFirst(stories);
  return saveStoryAnswer(database, { claimId, storyId, at, round, nextAskAt });
}

async function deliverAll(at: Date) {
  let started = 0;
  for (;;) {
    const round = await deliverNextRound(database, { at, exceptIds: [] });
    if (round.status === 'none') {
      return started;
    }
    expect(round.errors).toEqual([]);
    started += round.started;
  }
}

function listHits(signalId: string) {
  return database
    .select({
      ...{ facts: signalHits.facts, creditMicros: signalHits.creditMicros },
      ...{ happenedAt: signalHits.happenedAt, companyName: signalHits.companyName },
    })
    .from(signalHits)
    .where(eq(signalHits.signalId, signalId));
}

test('a confirmed round makes one signal, dated by its first news', async () => {
  const signalId = await watch();
  const published = after(dayMs);
  await readNews(
    after(2 * dayMs),
    [signalId],
    [
      { at: new Date(published.getTime() + 3_600_000), amounts: [25_000_000] },
      { at: published, title: 'Sarwa closes Series B' },
    ],
  );
  expect(await database.$count(fundingStories)).toBe(1);
  expect(await deliverAll(after(2 * dayMs))).toBe(0);

  expect(await answer(after(2 * dayMs), [signalId], seriesB)).toBe(true);
  expect(await deliverAll(after(2 * dayMs))).toBe(1);
  expect(await deliverAll(after(2 * dayMs))).toBe(0);
  expect(await listHits(signalId)).toEqual([
    {
      ...{ happenedAt: published, companyName: 'Sarwa', creditMicros: 10_000 },
      facts: {
        ...{ kind: 'funding_raised', round: 'Series B', amount: 25_000_000 },
        ...{ announcedOn: '2026-12-29', investors: ['Mubadala'] },
        link: 'https://press.example/sarwa',
      },
    },
  ]);
});

test('a round without its own article links to the news', async () => {
  const signalId = await watch();
  await readNews(after(dayMs), [signalId], [{ at: inMinutes(5) }]);
  await answer(after(dayMs), [signalId], { ...seriesB, link: null });
  await deliverAll(after(dayMs));
  expect(await listHits(signalId)).toMatchObject([
    { facts: { link: `https://news.example/${String(inMinutes(5).getTime())}` } },
  ]);
});

test('news joins its story, and another amount starts a new one', async () => {
  const signalId = await watch();
  await readNews(after(dayMs), [signalId], [{ at: after(dayMs / 2), amounts: [25_000_000] }]);
  await readNews(
    after(9 * dayMs),
    [signalId],
    [
      { at: after(3 * dayMs), amounts: [25_100_000] },
      { at: after(8 * dayMs), amounts: [90_000_000] },
    ],
  );
  const stories = await database
    .select()
    .from(fundingStories)
    .orderBy(fundingStories.firstPublishedAt);
  expect(stories).toMatchObject([
    {
      ...{ firstPublishedAt: after(dayMs / 2), lastPublishedAt: after(3 * dayMs) },
      ...{ amounts: [25_000_000, 25_100_000], nextAskAt: after(dayMs), timesAsked: 0 },
    },
    { firstPublishedAt: after(8 * dayMs), amounts: [90_000_000], nextAskAt: after(9 * dayMs) },
  ]);
});

test('two stories about one round make one signal', async () => {
  const signalId = await watch();
  await readNews(
    after(5 * dayMs),
    [signalId],
    [
      { at: after(dayMs), amounts: [25_000_000] },
      { at: after(2 * dayMs), amounts: [40_000_000] },
    ],
  );
  await answer(after(5 * dayMs), [signalId], seriesB);
  const second = { ...seriesB, id: 'round-2', happenedOn: '2026-12-31' };
  const { claimId, stories } = await claimStories(after(6 * dayMs), [signalId]);
  const place = { claimId, storyId: takeFirst(stories).id, at: after(6 * dayMs) };
  await saveStoryAnswer(database, { ...place, round: second, nextAskAt: null });
  expect(await database.$count(fundingRounds)).toBe(1);
  expect(await deliverAll(after(6 * dayMs))).toBe(1);
  expect(await listHits(signalId)).toHaveLength(1);
});

test('a round whose first news came before the signal was on makes no signal', async () => {
  const early = await watch(null, { enabledSince: after(-20 * dayMs) });
  const late = await watch(null, { enabledSince: after(2 * dayMs) });
  await readNews(
    after(10 * dayMs),
    [early, late],
    [
      { at: after(dayMs), title: 'Sarwa closes Series B' },
      { at: after(9 * dayMs), amounts: [25_000_000] },
    ],
  );
  expect(await database.$count(fundingStories)).toBe(2);
  const { claimId, stories } = await claimStories(after(10 * dayMs), [late]);
  const place = { claimId, storyId: takeFirst(stories).id, at: after(10 * dayMs) };
  await saveStoryAnswer(database, { ...place, round: seriesB, nextAskAt: null });
  expect(await deliverAll(after(10 * dayMs))).toBe(1);
  expect(await listHits(early)).toMatchObject([{ happenedAt: after(dayMs) }]);
  expect(await listHits(late)).toEqual([]);
});

test('one search and one question serve all workspaces, each by its own rules', async () => {
  const any = await watch();
  const small = await watch(10_000_000);
  const large = await watch(50_000_000);
  const late = await watch(null, { enabledSince: after(3 * dayMs) });
  const all = [any, small, large, late];
  await readNews(after(4 * dayMs), all, [{ at: after(dayMs) }]);
  expect((await claim(after(4 * dayMs), all)).companies).toEqual([]);
  expect((await claimStories(after(4 * dayMs), [late])).stories).toEqual([]);
  await answer(after(4 * dayMs), all, seriesB);
  expect((await claimStories(after(5 * dayMs), all)).stories).toEqual([]);

  expect(await deliverAll(after(4 * dayMs))).toBe(2);
  expect(await listHits(any)).toHaveLength(1);
  expect(await listHits(small)).toHaveLength(1);
  expect(await listHits(large)).toEqual([]);
  expect(await listHits(late)).toEqual([]);
});

test('a round without a known amount only counts for any round', async () => {
  const any = await watch();
  const small = await watch(1);
  await readNews(after(dayMs), [any, small], [{ at: inMinutes(5) }]);
  await answer(after(dayMs), [any, small], { ...seriesB, amount: null });
  expect(await deliverAll(after(dayMs))).toBe(1);
  expect(await listHits(any)).toMatchObject([{ facts: { amount: null } }]);
  expect(await listHits(small)).toEqual([]);
});

test('a story without an answer waits for its next question', async () => {
  const signalId = await watch();
  await readNews(after(dayMs), [signalId], [{ at: inMinutes(5) }]);
  await answer(after(dayMs), [signalId], null, after(4 * dayMs));
  expect((await claimStories(after(3 * dayMs), [signalId])).stories).toEqual([]);

  const failed = await claimStories(after(4 * dayMs), [signalId]);
  expect(failed.stories).toMatchObject([{ domain, timesAsked: 1, attempts: 1 }]);
  const { id: storyId } = takeFirst(failed.stories);
  await releaseFundingStory(database, {
    ...{ claimId: failed.claimId, storyId, nextAskAt: after(5 * dayMs), isNewAttempt: true },
  });
  expect((await claimStories(after(5 * dayMs), [signalId])).stories).toMatchObject([
    { timesAsked: 1, attempts: 2 },
  ]);
  const at = after(6 * dayMs);
  await answer(at, [signalId], null);
  expect((await claimStories(after(20 * dayMs), [signalId])).stories).toEqual([]);
});

test('gives each story to one worker, and forgets the answer of a slow one', async () => {
  const signalId = await watch();
  await readNews(after(dayMs), [signalId], [{ at: inMinutes(5) }]);
  const slow = await claimStories(after(dayMs), [signalId]);
  expect(slow.stories).toHaveLength(1);
  expect((await claimStories(after(dayMs), [signalId])).stories).toEqual([]);
  const at = after(dayMs + 120_000);
  expect((await claimStories(at, [signalId])).stories).toHaveLength(1);
  const { id: storyId } = takeFirst(slow.stories);
  expect(
    await saveStoryAnswer(database, {
      ...{ claimId: slow.claimId, storyId, at, round: seriesB, nextAskAt: null },
    }),
  ).toBe(false);
  expect(await database.$count(fundingRounds)).toBe(0);
});

test('gives each company to one worker with the names the lists use', async () => {
  const first = await watch(null, { leads: [sarwa, { ...sarwa, company: 'Sarwa LLC' }] });
  const second = await watch(null, { leads: [{ ...sarwa, country: 'Egypt' }] });
  const { claimId, companies } = await claim(start, [first, second]);
  expect(companies).toEqual([
    {
      ...{ domain, searchedAt: null, names: ['Sarwa', 'Sarwa LLC'] },
      countries: ['United Arab Emirates', 'Egypt'],
    },
  ]);
  expect((await claim(start, [first])).companies).toEqual([]);

  await releaseFundingCompany(database, { claimId, domain, nextCheckAt: inMinutes(30) });
  await releaseFundingCompany(database, { claimId, domain, nextCheckAt: start });
  expect((await claim(inMinutes(29), [first])).companies).toEqual([]);
  expect((await claim(inMinutes(30), [second])).companies).toMatchObject([
    { domain, names: ['Sarwa'], countries: ['Egypt'] },
  ]);
  const at = inMinutes(40);
  const news = { claimId, domain, at, articles: [], nextCheckAt: after(weekMs) };
  expect(await saveFundingNews(database, news)).toBe(false);
  expect((await claim(after(dayMs), [])).companies).toEqual([]);
});

test('gives the usual name of each workspace before the other names of anybody', async () => {
  const name = (company: string) => ({ ...sarwa, company });
  const wrong = ['Wrong One', 'Wrong One', 'Wrong One', 'Wrong Two', 'Wrong Two'].map(name);
  const first = await watch(null, { leads: wrong });
  const second = await watch(null, { leads: [name('Sarwa')] });
  expect((await claim(start, [first, second])).companies).toMatchObject([
    { names: ['Wrong One', 'Sarwa', 'Wrong Two'] },
  ]);
});

test('says which signals watch a company', async () => {
  const first = await watch();
  const second = await watch(5);
  const watching = await listWatchingSignals(database, { kind: 'funding_raised', domain });
  expect(watching.map(({ id }) => id).toSorted()).toEqual([first, second].toSorted());
  const other = { kind: 'funding_raised' as const, domain: 'other.example' };
  expect(await listWatchingSignals(database, other)).toEqual([]);
  expect(await listWatchingSignals(database, { kind: 'job_posted', domain })).toEqual([]);
});

test('forgets old rounds and companies nobody watches', async () => {
  const signalId = await watch();
  await readNews(after(dayMs), [signalId], [{ at: inMinutes(5) }]);
  await answer(after(dayMs), [signalId], seriesB);
  const purge = (companiesBefore: Date, newsBefore: Date) =>
    purgeFunding(database, { companiesBefore, newsBefore });

  await purge(after(100 * dayMs), start);
  expect(await database.$count(fundingRounds)).toBe(1);
  expect(await database.$count(fundingStories)).toBe(1);
  await purge(after(100 * dayMs), after(2 * dayMs));
  expect(await database.$count(fundingRounds)).toBe(0);
  expect(await database.$count(fundingStories)).toBe(0);
  expect(await database.$count(fundingCompanies)).toBe(1);

  await database.delete(trackedSignals);
  await purge(after(dayMs), start);
  expect(await database.$count(fundingCompanies)).toBe(1);
  await purge(after(100 * dayMs), start);
  expect(await database.$count(fundingCompanies)).toBe(0);
});
