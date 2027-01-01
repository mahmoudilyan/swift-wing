import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterEach, expect, test } from 'vitest';
import {
  claimCareersPages,
  deliverNextCareersPost,
  indexWorkspaceChanges,
  noteSourceKnows,
  purgeCareersPages,
  releaseCareersPage,
  saveCareersLook,
  seedCareersPages,
} from '../src/index.ts';
import { careersPages, careersPosts, signalHits, trackedSignals } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSignal } from './signal-fixture.ts';
import { after, dayMs, inMinutes, start } from './signal-world.ts';

const database = await openTestDatabase();
const weekMs = 7 * dayMs;
const url = 'https://noor.example/careers';

afterEach(async () => {
  await database.delete(trackedSignals);
  await database.delete(careersPages);
});

async function watch(words: string[] = ['Buyer'], enabledSince = start) {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, {
    ...{ workspaceId, fields: ['company', 'company_domain'] },
    leads: [{ company: 'Noor', company_domain: 'noor.example' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  return createSignal(database, {
    ...{ workspaceId, sheetId, name: 'Hiring', createdBy: 'user_1', enabledSince },
    ...{ kind: 'job_posted', monthlyLimitMicros: 100_000, restDays: 0 },
    settings: { kind: 'job_posted', sheetId, words, lookIn: 'title' },
  });
}

async function claim(at: Date, signalIds: string[]) {
  const claimId = randomUUID();
  await seedCareersPages(database, { at, signalIds });
  const until = new Date(at.getTime() + 60_000);
  const pages = await claimCareersPages(database, { at, until, limit: 5, claimId, signalIds });
  return { claimId, pages };
}

const describeJobs = (titles: readonly string[]) =>
  titles.map((title) => ({ title, link: `${url}/${encodeURIComponent(title)}` }));

async function look(at: Date, signalIds: string[], titles: readonly string[], place = url) {
  const { claimId } = await claim(at, signalIds);
  const isSaved = await saveCareersLook(database, {
    ...{ claimId, domain: 'noor.example', at, url: place, jobs: describeJobs(titles) },
    nextCheckAt: new Date(at.getTime() + weekMs),
  });
  expect(isSaved).toBe(true);
}

async function deliverAll(at: Date) {
  let started = 0;
  for (;;) {
    const post = await deliverNextCareersPost(database, { at, exceptIds: [] });
    if (post.status === 'none') {
      return started;
    }
    expect(post.errors).toEqual([]);
    started += post.started;
  }
}

async function listTitles(signalId: string) {
  const hits = await database
    .select({ facts: signalHits.facts })
    .from(signalHits)
    .where(and(eq(signalHits.signalId, signalId), isNull(signalHits.holdReason)))
    .orderBy(asc(signalHits.createdAt));
  return hits.map(({ facts }) => facts);
}

test('the first look counts nothing, and a new title counts from the second look on', async () => {
  const signalId = await watch();
  await look(inMinutes(1), [signalId], ['Senior Buyer']);
  expect(await deliverAll(inMinutes(2))).toBe(0);

  const next = after(weekMs + 60_000);
  await look(next, [signalId], ['Senior Buyer', 'Junior buyer', 'Painter']);
  expect(await deliverAll(next)).toBe(1);
  expect(await deliverAll(next)).toBe(0);
  expect(await listTitles(signalId)).toEqual([
    {
      ...{ kind: 'job_posted', title: 'Junior buyer', place: '', publishedOn: '2027-01-04' },
      link: `${url}/Junior%20buyer`,
    },
  ]);
});

test('a title that was gone for a while does not count again', async () => {
  const signalId = await watch();
  await look(inMinutes(1), [signalId], ['Buyer', 'Painter']);
  await look(after(weekMs + 60_000), [signalId], ['Painter']);
  await look(after(2 * weekMs + 120_000), [signalId], ['Buyer', 'Painter']);
  expect(await deliverAll(after(2 * weekMs + 120_000))).toBe(0);
});

test('an empty page is a first look too', async () => {
  const signalId = await watch();
  await look(inMinutes(1), [signalId], []);
  const next = after(weekMs + 60_000);
  await look(next, [signalId], ['Buyer']);
  expect(await deliverAll(next)).toBe(1);
});

test('many new titles count on a page that had none', async () => {
  const signalId = await watch();
  await look(inMinutes(1), [signalId], []);
  const next = after(weekMs + 60_000);
  await look(next, [signalId], ['Buyer', 'Cook', 'Clerk', 'Driver']);
  expect(await deliverAll(next)).toBe(1);
  await look(after(2 * weekMs + 120_000), [signalId], ['Buyer', 'Cook', 'Clerk', 'Driver']);
  expect(await listTitles(signalId)).toHaveLength(1);
});

test('many titles at another address of the page are a new start', async () => {
  const signalId = await watch();
  await look(inMinutes(1), [signalId], []);
  const next = after(weekMs + 60_000);
  const jobs = ['Buyer', 'Cook', 'Clerk', 'Driver'];
  await look(next, [signalId], jobs, 'https://noor.bamboohr.com/careers');
  expect(await deliverAll(next)).toBe(0);
});

test('a page with only other titles is a new start', async () => {
  const signalId = await watch();
  await look(inMinutes(1), [signalId], ['Painter', 'Driver', 'Cook']);
  const next = after(weekMs + 60_000);
  await look(next, [signalId], ['Buyer', 'Senior Buyer']);
  expect(await deliverAll(next)).toBe(0);
});

test('one look serves all workspaces, and only counts what is new since each was on', async () => {
  const first = await watch();
  const second = await watch(['buyer']);
  const late = await watch(['Buyer'], after(3 * dayMs));
  const other = await watch(['Painter']);
  const all = [first, second, late, other];
  await look(inMinutes(1), all, []);
  expect((await claim(inMinutes(5), all)).pages).toEqual([]);
  const next = after(weekMs + 60_000);
  await look(next, all, ['Buyer']);

  expect(await deliverAll(next)).toBe(2);
  expect(await listTitles(first)).toHaveLength(1);
  expect(await listTitles(second)).toHaveLength(1);
  expect(await listTitles(late)).toEqual([]);
  expect(await listTitles(other)).toEqual([]);
});

test('keeps what the source said, and gives each page to one worker', async () => {
  const signalId = await watch();
  const { claimId, pages } = await claim(start, [signalId]);
  const place = { claimId, domain: 'noor.example' };
  expect(pages).toEqual([
    { domain: 'noor.example', isKnownToSource: null, askedSourceAt: null, url: null },
  ]);
  expect((await claim(start, [signalId])).pages).toEqual([]);

  await noteSourceKnows(database, { ...place, at: start, isKnownToSource: false });
  await releaseCareersPage(database, {
    ...place,
    nextCheckAt: inMinutes(30),
    lookedAt: start,
    url,
  });
  await releaseCareersPage(database, { ...place, nextCheckAt: start, url: null });
  expect((await claim(inMinutes(29), [signalId])).pages).toEqual([]);
  expect((await claim(inMinutes(30), [signalId])).pages).toEqual([
    { domain: 'noor.example', isKnownToSource: false, askedSourceAt: start, url },
  ]);
  expect((await claim(after(dayMs), [])).pages).toEqual([]);
});

test('a worker that was too slow saves nothing', async () => {
  const signalId = await watch();
  const slow = await claim(start, [signalId]);
  await claim(inMinutes(2), [signalId]);
  expect(
    await saveCareersLook(database, {
      ...{ claimId: slow.claimId, domain: 'noor.example', at: inMinutes(3), url },
      ...{ jobs: describeJobs(['Buyer']), nextCheckAt: after(weekMs) },
    }),
  ).toBe(false);
  expect(await database.$count(careersPosts)).toBe(0);
});

test('forgets pages nobody watches and titles nobody saw for long', async () => {
  const signalId = await watch();
  await look(inMinutes(1), [signalId], ['Buyer', 'Painter']);
  await look(after(weekMs + 60_000), [signalId], ['Painter']);
  const purge = (at: Date) =>
    purgeCareersPages(database, { pagesBefore: at, postsBefore: after(dayMs) });

  await purge(after(100 * dayMs));
  expect(await database.select({ title: careersPosts.title }).from(careersPosts)).toEqual([
    { title: 'Painter' },
  ]);
  await database.delete(trackedSignals);
  await purge(after(dayMs));
  expect(await database.$count(careersPages)).toBe(1);
  await purge(after(100 * dayMs));
  expect(await database.$count(careersPages)).toBe(0);
});
