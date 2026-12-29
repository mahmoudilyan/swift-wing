import { asc, eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import {
  purgeSourceCalls,
  reserveSourceCall,
  settleSourceCall,
  sumSourceCosts,
} from '../src/index.ts';
import { signalSourceCalls, signalSourceDays, workspaceUsage } from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';
import { after, dayMs, inMinutes, start } from './signal-world.ts';

const database = await openTestDatabase();
const limitMicros = 10_000;

beforeEach(async () => {
  await database.delete(signalSourceDays);
});

function reserve(micros = 1000, at = start) {
  return reserveSourceCall(database, { source: 'job_posts', micros, limitMicros, at });
}

async function reserveId(micros?: number, at?: Date) {
  const reserved = await reserve(micros, at);
  if (reserved.status !== 'reserved') {
    throw new Error(reserved.status);
  }
  return reserved.callId;
}

async function readDays() {
  return database
    .select({ day: signalSourceDays.day, spentMicros: signalSourceDays.spentMicros })
    .from(signalSourceDays)
    .orderBy(asc(signalSourceDays.day));
}

test('many workers together never reserve more than the limit of the day', async () => {
  const answers = await Promise.all(Array.from({ length: 40 }, () => reserve()));

  expect(answers.filter(({ status }) => status === 'reserved')).toHaveLength(10);
  const stopped = answers.filter((answer) => answer.status === 'limit_reached');
  expect(stopped).toHaveLength(30);
  expect(stopped.filter(({ isFirst }) => isFirst)).toHaveLength(1);
  expect(await readDays()).toEqual([{ day: '2026-12-28', spentMicros: 10_000 }]);
});

test('the real cost replaces what was reserved, once', async () => {
  const callId = await reserveId(4000);
  await Promise.all(
    [1, 2, 3].map(() => settleSourceCall(database, { callId, costMicros: 1750, at: inMinutes(1) })),
  );

  expect(await readDays()).toEqual([{ day: '2026-12-28', spentMicros: 1750 }]);
  await settleSourceCall(database, {
    ...{ callId: await reserveId(1000), costMicros: 3000 },
    at: inMinutes(1),
  });
  expect(await readDays()).toEqual([{ day: '2026-12-28', spentMicros: 4750 }]);
});

test('a call with an unknown cost, or a worker that is gone, keeps the whole price', async () => {
  await settleSourceCall(database, { callId: await reserveId(6000), costMicros: null, at: start });
  await reserveId(3000);

  expect(await reserve(1001)).toEqual({
    status: 'limit_reached',
    spentMicros: 9000,
    isFirst: true,
  });
  expect(await reserve(1001)).toMatchObject({ isFirst: false });
  expect(await reserve(1000)).toMatchObject({ status: 'reserved' });
});

test('a new day in UTC starts with nothing spent', async () => {
  await reserveId(10_000, new Date('2026-12-28T23:59:59Z'));
  const nextDay = new Date('2026-12-29T00:00:00Z');
  const callId = await reserveId(9000, nextDay);
  await settleSourceCall(database, { callId, costMicros: 0, at: after(2 * dayMs) });

  expect(await readDays()).toEqual([
    { day: '2026-12-28', spentMicros: 10_000 },
    { day: '2026-12-29', spentMicros: 0 },
  ]);
});

test('a limit of zero allows no call that costs something', async () => {
  const free = { source: 'news', limitMicros: 0, at: start };
  expect(await reserveSourceCall(database, { ...free, micros: 1 })).toMatchObject({
    status: 'limit_reached',
  });
  expect(await reserveSourceCall(database, { ...free, micros: 0 })).toMatchObject({
    status: 'reserved',
  });
});

test('the costs are ours, never credits of a customer', async () => {
  const early = await reserveId(1000, start);
  const late = await reserveId(2000, inMinutes(10));
  await settleSourceCall(database, { callId: early, costMicros: 700, at: inMinutes(11) });
  await settleSourceCall(database, { callId: late, costMicros: 1500, at: inMinutes(11) });
  await reserveId(3000, inMinutes(5));

  expect(await sumSourceCosts(database, { from: start, to: inMinutes(10) })).toBe(700);
  expect(await sumSourceCosts(database, { from: start, to: inMinutes(11) })).toBe(2200);
  expect(await sumSourceCosts(database, { from: inMinutes(12), to: inMinutes(13) })).toBe(0);
  expect(await database.$count(workspaceUsage)).toBe(0);
});

test('forgets old days with their calls', async () => {
  const callId = await reserveId(1000, start);
  await reserveId(1000, after(2 * dayMs));

  await purgeSourceCalls(database, { before: after(dayMs) });

  expect(await database.$count(signalSourceCalls, eq(signalSourceCalls.id, callId))).toBe(0);
  expect(await readDays()).toEqual([{ day: '2026-12-30', spentMicros: 1000 }]);
});
