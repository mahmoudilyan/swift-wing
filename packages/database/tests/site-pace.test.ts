import type { SiteCheck } from '@swift-wing/shared';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  createSitePace,
  findKnownSiteCheck,
  keepSiteCheck,
  purgeSiteNetworks,
} from '../src/index.ts';
import { siteChecks, siteNetworks } from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const minuteMs = 60_000;
const slow = createSitePace(database, { storeMs: minuteMs });

const letPass = (network: string) =>
  database
    .update(siteNetworks)
    .set({ nextVisitAt: sql`now()`, pausedUntil: sql`now()` })
    .where(eq(siteNetworks.network, network));

const roundMinutes = (ms: number) => Math.round(ms / minuteMs);

test('lets one of many workers visit a platform, and the others wait', async () => {
  const other = createSitePace(database, { storeMs: minuteMs });
  const turns = await Promise.all(
    Array.from({ length: 30 }, (_, index) => (index % 2 === 0 ? slow : other).claim('salla')),
  );

  expect(turns.filter(({ isMine }) => isMine)).toHaveLength(1);
  const [missed] = turns.filter((turn) => !turn.isMine);
  expect(missed).toMatchObject({ isPaused: false });
  expect(roundMinutes(missed?.isMine === false ? missed.waitMs : 0)).toBe(1);
  expect(await slow.claim('zid')).toEqual({ isMine: true });
});

test('never visits a platform faster than the pace', async () => {
  const pace = createSitePace(database, { storeMs: 100 });
  const claimedAt: number[] = [];
  const startedAt = performance.now();
  async function work() {
    while (performance.now() - startedAt < 1000) {
      if ((await pace.claim('fast')).isMine) {
        claimedAt.push(performance.now());
      }
    }
  }
  await Promise.all([work(), work(), work(), work()]);

  expect(claimedAt.length).toBeGreaterThan(3);
  expect(claimedAt.length).toBeLessThanOrEqual(11);
});

test('pauses the whole platform for longer each time, up to an hour', async () => {
  const waits: number[] = [];
  for (let round = 0; round < 7; round += 1) {
    const [first, second] = await Promise.all([
      slow.notePause('refusing', null),
      slow.notePause('refusing', null),
    ]);
    waits.push(roundMinutes(Math.max(first.waitMs, second.waitMs)));
    expect(await slow.claim('refusing')).toMatchObject({ isMine: false, isPaused: true });
    await letPass('refusing');
  }
  expect(waits).toEqual([3, 6, 12, 24, 48, 60, 60]);
});

test('follows the time a platform asks for, but no longer than an hour', async () => {
  expect(roundMinutes((await slow.notePause('asking', 10 * minuteMs)).waitMs)).toBe(10);
  expect(roundMinutes((await slow.notePause('asking', 5 * minuteMs)).waitMs)).toBe(10);
  await letPass('asking');
  expect(roundMinutes((await slow.notePause('asking', 600 * minuteMs)).waitMs)).toBe(60);
});

test('forgets the refusals after twenty good answers in a row', async () => {
  await slow.notePause('good', null);
  await slow.noteAnswer('good');
  await letPass('good');
  for (let answer = 0; answer < 19; answer += 1) {
    await slow.noteAnswer('good');
  }
  expect(await slow.notePause('good', null)).toMatchObject({ hasAnsweredOthers: true });
  await letPass('good');
  const again = await slow.notePause('good', null);
  expect(again.hasAnsweredOthers).toBe(false);
  expect(roundMinutes(again.waitMs)).toBe(12);

  await letPass('good');
  await Promise.all(Array.from({ length: 20 }, () => slow.noteAnswer('good')));
  expect(roundMinutes((await slow.notePause('good', null)).waitMs)).toBe(3);
});

test('takes a refusal for one of the whole platform only when no store answers', async () => {
  await slow.claim('guarded');
  const refuse = async () => (await slow.noteRefusal('guarded')).isWholeNetwork;

  expect([await refuse(), await refuse()]).toEqual([false, false]);
  await slow.noteAnswer('guarded');
  expect([await refuse(), await refuse(), await refuse()]).toEqual([false, false, true]);

  await slow.notePause('guarded', null);
  await letPass('guarded');
  expect(await refuse()).toBe(true);
  await slow.noteAnswer('guarded');
  expect(await refuse()).toBe(false);
});

test('forgets networks nobody visits any more', async () => {
  await slow.claim('old');
  await purgeSiteNetworks(database, { before: new Date(Date.now() - minuteMs) });
  expect(await database.$count(siteNetworks, eq(siteNetworks.network, 'old'))).toBe(1);
  await purgeSiteNetworks(database, { before: new Date(Date.now() + 120 * minuteMs) });
  expect(await database.$count(siteNetworks)).toBe(0);
});

const day = 24 * 60 * minuteMs;
const checkedAt = new Date('2026-12-20T10:00:00Z');
const live: SiteCheck = {
  ...{ state: 'live', technologies: ['salla'], missingTechnologies: ['tabby'] },
  ...{ countryHint: 'SA', emails: ['a@shop.example'], phones: [], whatsapp: null },
  ...{
    instagram: null,
    tiktok: null,
    snapchat: null,
    commercialRegistration: null,
    productCount: null,
    tools: ['meta_pixel', 'hubspot'],
    checkedAt,
  },
};

test('uses a check again for a week, and one of a blocked website for a day', async () => {
  const find = (domain: string, days: number) =>
    findKnownSiteCheck(database, { domain, at: new Date(checkedAt.getTime() + days * day) });
  await keepSiteCheck(database, { domain: 'www.Shop.example', check: live });
  await keepSiteCheck(database, { domain: 'shut.example', check: { ...live, state: 'blocked' } });

  expect(await find('shop.example', 6.9)).toEqual(live);
  expect(await find('shop.example', 7)).toBeUndefined();
  expect(await find('shut.example', 0.9)).toMatchObject({ state: 'blocked' });
  expect(await find('shut.example', 1)).toBeUndefined();

  const older = { ...live, state: 'gone' as const, checkedAt: new Date(checkedAt.getTime() - day) };
  await keepSiteCheck(database, { domain: 'shop.example', check: older });
  expect(await find('shop.example', 1)).toEqual(live);
});

test('reads a website again when its check is older than what is read today', async () => {
  const domain = 'early.example';
  await keepSiteCheck(database, { domain, check: live });
  await database.update(siteChecks).set({ reading: 1 }).where(eq(siteChecks.domain, domain));
  expect(await findKnownSiteCheck(database, { domain, at: checkedAt })).toBeUndefined();

  await keepSiteCheck(database, { domain, check: { ...live, tiktok: 'https://tiktok.com/@shop' } });
  expect(await findKnownSiteCheck(database, { domain, at: checkedAt })).toMatchObject({
    tiktok: 'https://tiktok.com/@shop',
  });
});

test('remembers that a website sells nothing', async () => {
  const domain = 'empty.example';
  await keepSiteCheck(database, { domain, check: { ...live, productCount: 0 } });
  expect(await findKnownSiteCheck(database, { domain, at: checkedAt })).toMatchObject({
    productCount: 0,
  });
});
