import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, expect, test } from 'vitest';
import {
  claimSignalChecks,
  finishSignalCheck,
  listTrackedSignals,
  releaseSignalChecks,
  saveSignalCheckProgress,
} from '../src/index.ts';
import { signalSchedules, trackedSignals } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSignal } from './signal-fixture.ts';
import { after, dayMs, inMinutes, start } from './signal-world.ts';

const database = await openTestDatabase();

afterEach(async () => {
  await database.delete(trackedSignals);
});

async function watch(allowanceMicros: number | null = null, enabledSince: Date | null = start) {
  const workspaceId = await createWorkspace(database, allowanceMicros);
  const { sheetId } = await createLeadList(database, { workspaceId, leads: [] });
  const signalId = await createSignal(database, {
    ...{ workspaceId, sheetId, name: 'Hiring', createdBy: 'user_1', enabledSince },
    ...{ kind: 'job_posted', monthlyLimitMicros: 100_000 },
    settings: { kind: 'job_posted', sheetId, words: ['Buyer'], lookIn: 'title' },
  });
  return { workspaceId, sheetId, signalId };
}

function claim(at: Date, limit = 10, claimId = randomUUID()) {
  const until = new Date(at.getTime() + 60_000);
  return claimSignalChecks(database, { kind: 'job_posted', at, until, limit, claimId });
}

const idsOf = (claimed: Awaited<ReturnType<typeof claim>>) =>
  claimed.map(({ signalId }) => signalId);

test('a new signal is due at once, for the time since it was switched on', async () => {
  const { sheetId, signalId, workspaceId } = await watch();

  expect(await claim(inMinutes(5))).toEqual([
    {
      ...{ signalId, workspaceId, sheetId },
      settings: { kind: 'job_posted', sheetId, words: ['Buyer'], lookIn: 'title' },
      ...{ enabledSince: start, dueAt: inMinutes(5), progress: null },
      from: start,
      to: inMinutes(5),
    },
  ]);
});

test('gives each signal to one worker, and again when a worker is gone', async () => {
  const signals = await Promise.all(Array.from({ length: 6 }, () => watch()));
  const claimed = await Promise.all(Array.from({ length: 5 }, () => claim(start, 2)));

  const ids = claimed.flatMap(idsOf);
  expect(new Set(ids).size).toBe(ids.length);
  const rest = await claim(start);
  expect([...ids, ...idsOf(rest)].toSorted()).toEqual(
    signals.map(({ signalId }) => signalId).toSorted(),
  );
  expect(await claim(after(30_000))).toEqual([]);
  expect(await claim(after(61_000))).toHaveLength(6);
});

test('a finished check is due again later, for the time after the one that was read', async () => {
  const { signalId } = await watch();
  const claimId = randomUUID();
  const [{ to } = { to: start }] = await claim(inMinutes(1), 10, claimId);
  const nextCheckAt = after(dayMs);

  expect(
    await finishSignalCheck(database, {
      ...{ claimId, signalId, nextCheckAt },
      ...{ readUntil: to, at: inMinutes(3) },
    }),
  ).toBe(true);

  expect(await claim(after(dayMs - 1))).toEqual([]);
  expect(await claim(after(dayMs))).toMatchObject([{ signalId, from: inMinutes(1) }]);
});

test('a check that failed is repeated for the same period', async () => {
  const { signalId } = await watch();
  const [first, second] = [randomUUID(), randomUUID()];
  await claim(inMinutes(1), 10, first);
  await releaseSignalChecks(database, { claimId: first, signalIds: [signalId] });
  expect(await claim(inMinutes(2), 10, second)).toMatchObject([{ signalId, from: start }]);

  await releaseSignalChecks(database, {
    ...{ claimId: second, signalIds: [signalId] },
    retryAt: inMinutes(30),
  });
  expect(await claim(inMinutes(29))).toEqual([]);
  expect(await claim(inMinutes(30))).toMatchObject([{ signalId, from: start }]);
});

test('a worker that was too slow changes nothing of the one that took over', async () => {
  const { signalId } = await watch();
  const [slow, next] = [randomUUID(), randomUUID()];
  await claim(start, 10, slow);
  await claim(inMinutes(2), 10, next);

  const finish = (claimId: string) =>
    finishSignalCheck(database, {
      ...{ claimId, signalId, readUntil: inMinutes(2) },
      ...{ at: inMinutes(3), nextCheckAt: after(dayMs) },
    });
  expect(await finish(slow)).toBe(false);
  await releaseSignalChecks(database, { claimId: slow, signalIds: [signalId] });
  expect(await claim(inMinutes(2.5))).toEqual([]);
  expect(await finish(next)).toBe(true);
  expect(await finish(next)).toBe(false);
});

test('starts anew from the moment a signal was changed or switched on again', async () => {
  const { signalId } = await watch();
  const claimId = randomUUID();
  await claim(start, 10, claimId);
  await finishSignalCheck(database, {
    ...{ claimId, signalId, readUntil: start },
    ...{ at: start, nextCheckAt: after(dayMs) },
  });
  await database
    .update(trackedSignals)
    .set({ enabledSince: inMinutes(60) })
    .where(eq(trackedSignals.id, signalId));

  expect(await claim(after(dayMs))).toMatchObject([{ from: inMinutes(60) }]);
});

test('goes on where a check was cut off, until it is finished or the signal changed', async () => {
  const { signalId } = await watch();
  const progress = (since: Date) => ({
    ...{ since: since.toISOString(), from: start.toISOString(), to: inMinutes(1).toISOString() },
    ...{ passed: 'noor.example', postsRead: 3, batch: null },
  });
  const save = async (at: Date, since: Date, claimId = randomUUID()) => {
    await claim(at, 10, claimId);
    const until = new Date(at.getTime() + 60_000);
    const options = { signalId, progress: progress(since), until };
    expect(await saveSignalCheckProgress(database, { claimId, ...options })).toBe(true);
    expect(await saveSignalCheckProgress(database, { claimId: randomUUID(), ...options })).toBe(
      false,
    );
    await releaseSignalChecks(database, { claimId, signalIds: [signalId] });
  };
  await save(inMinutes(1), start);
  expect(await claim(inMinutes(5))).toMatchObject([{ progress: progress(start) }]);

  await save(inMinutes(10), after(-dayMs));
  const claimId = randomUUID();
  expect(await claim(inMinutes(12), 10, claimId)).toMatchObject([{ progress: null }]);
  const finished = { readUntil: inMinutes(12), at: inMinutes(12), nextCheckAt: inMinutes(20) };
  await finishSignalCheck(database, { claimId, signalId, ...finished });
  const [schedule] = await database.select().from(signalSchedules);
  expect(schedule).toMatchObject({ progress: null, claimId: null });
});

test('leaves out what is off or has no credits, and forgets what was deleted', async () => {
  const { signalId } = await watch();
  await watch(null, null);
  await watch(999);

  expect(idsOf(await claim(start))).toEqual([signalId]);
  await database.delete(trackedSignals).where(eq(trackedSignals.id, signalId));
  expect(await database.$count(signalSchedules, eq(signalSchedules.signalId, signalId))).toBe(0);
});

test('the list of signals says when a signal was checked last', async () => {
  const { signalId, workspaceId } = await watch();
  const claimId = randomUUID();
  await claim(start, 10, claimId);
  await finishSignalCheck(database, {
    ...{ claimId, signalId, readUntil: start },
    ...{ at: inMinutes(3), nextCheckAt: after(dayMs) },
  });

  const { signals } = await listTrackedSignals(database, { workspaceId, at: inMinutes(4) });
  expect(signals).toMatchObject([
    { check: { state: 'watching', checkedAt: inMinutes(3).toISOString() } },
  ]);
});
