import { and, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { findUsage, recoverLookup } from '../src/index.ts';
import { lookups, workspaceUsage } from '../src/schema/index.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { december, found, january, readMoney, startRunningRun } from './running-run.ts';
import type { RunningRun } from './running-run.ts';

const database = await openTestDatabase();

function startRunning(options?: Parameters<typeof startRunningRun>[1]) {
  return startRunningRun(database, options);
}

function usageIn({ workspaceId }: RunningRun, at: Date) {
  return findUsage(database, { workspaceId, at });
}

async function whileUsageIsLocked<Result>(
  { workspaceId }: RunningRun,
  action: (transaction: Pick<typeof database, 'update'>) => Promise<Result>,
) {
  return database.transaction(async (transaction) => {
    await transaction
      .select({ month: workspaceUsage.month })
      .from(workspaceUsage)
      .where(
        and(eq(workspaceUsage.workspaceId, workspaceId), eq(workspaceUsage.month, '2026-12-01')),
      )
      .for('update');
    return action(transaction);
  });
}

test('600 parallel reservations in 3 runs never exceed the allowance', async () => {
  const first = await startRunning({ rowCount: 200, monthlyAllowanceMicros: 1_000_000 });
  const { workspaceId } = first;
  const second = await startRunning({ rowCount: 200, workspaceId });
  const third = await startRunning({ rowCount: 200, workspaceId });
  const threeRuns = [first, second, third];

  const reservations = await Promise.all(
    first.rowIds.flatMap((_, rowIndex) =>
      threeRuns.map(async (run) => ({
        run,
        rowIndex,
        reservation: await run.reserve(rowIndex),
      })),
    ),
  );

  const sent = reservations.flatMap(({ run, rowIndex, reservation }) =>
    reservation.kind === 'send' ? [{ run, rowIndex, lookupId: reservation.lookupId }] : [],
  );
  const refused = reservations.filter(({ reservation }) => reservation.kind === 'no_allowance');
  expect(sent).toHaveLength(142);
  expect(refused).toHaveLength(458);
  expect(await usageIn(first, december)).toEqual({
    reservedMicros: 994_000,
    spentMicros: 0,
    allowanceMicros: 1_000_000,
  });

  await Promise.all(
    sent.map(({ run, rowIndex, lookupId }, index) =>
      run.settle(
        rowIndex,
        lookupId,
        index % 2 === 0 ? found : { status: 'not_found', costMicros: 0 },
      ),
    ),
  );

  expect(await usageIn(first, december)).toMatchObject({ reservedMicros: 0, spentMicros: 497_000 });
  const totals = await Promise.all(threeRuns.map((run) => readMoney(database, run)));
  expect(totals.reduce((total, { spentMicros }) => total + (spentMicros ?? 0), 0)).toBe(497_000);
  expect(totals.reduce((total, { costMicros }) => total + costMicros, 0)).toBe(497_000);
  const [next] = refused;
  expect(await next?.run.reserve(next.rowIndex)).toMatchObject({ kind: 'send' });
});

test('two runs cannot both take the last of the allowance', async () => {
  const first = await startRunning({ monthlyAllowanceMicros: 14_000 });
  const second = await startRunning({ workspaceId: first.workspaceId });
  await first.send(0);

  const pending = await whileUsageIsLocked(first, async () => {
    const result = Promise.all([first.reserve(1), second.reserve(1)]);
    await waitForLockWaits(database, 2);
    return { result };
  });

  const kinds = (await pending.result).map(({ kind }) => kind);
  expect(kinds.toSorted()).toEqual(['no_allowance', 'send']);
  expect(await usageIn(first, december)).toMatchObject({ reservedMicros: 14_000 });
});

test('a full allowance still repeats a lookup already sent', async () => {
  const run = await startRunning({ monthlyAllowanceMicros: 7000 });
  const lookupId = await run.send(0);

  expect(await run.reserve(1)).toEqual({ kind: 'no_allowance' });
  expect(await run.reserve(0)).toEqual({ kind: 'repeat', lookupId });
  expect(await usageIn(run, december)).toEqual({
    reservedMicros: 7000,
    spentMicros: 0,
    allowanceMicros: 7000,
  });
});

test('each UTC month has its own allowance', async () => {
  const run = await startRunning({ monthlyAllowanceMicros: 7000 });
  await run.send(0);

  expect(await run.reserve(1)).toEqual({ kind: 'no_allowance' });
  expect(await run.reserve(1, { at: january })).toMatchObject({ kind: 'send' });
});

test('a lookup settles in the month it was reserved', async () => {
  const run = await startRunning({ monthlyAllowanceMicros: 7000 });
  const lookupId = await run.send(0);
  await run.send(1, { at: january });
  const before = await usageIn(run, january);

  expect(await run.settle(0, lookupId)).toBe(true);

  expect(await usageIn(run, december)).toMatchObject({ reservedMicros: 0, spentMicros: 7000 });
  expect(await usageIn(run, january)).toEqual(before);
  expect(before).toMatchObject({ reservedMicros: 7000, spentMicros: 0 });
});

test('a released lookup moves to the month it is sent again', async () => {
  const run = await startRunning();
  const { workspaceId, runId } = run;
  const lookupId = await run.send(0);
  await run.release(0, lookupId);
  expect(await run.reserve(0, { at: january })).toEqual({ kind: 'send', lookupId });
  await run.settle(0, lookupId, { status: 'unknown', failureReason: 'timeout' });
  expect(await usageIn(run, january)).toMatchObject({ reservedMicros: 0, spentMicros: 7000 });

  const answer = { ...found, costMicros: 2000 };
  expect(await recoverLookup(database, { workspaceId, runId, lookupId, answer })).toBe(true);

  expect(await usageIn(run, december)).toMatchObject({ reservedMicros: 0, spentMicros: 0 });
  expect(await usageIn(run, january)).toMatchObject({ reservedMicros: 0, spentMicros: 2000 });
});

test('an answer that waited while its lookup moved to another month changes nothing', async () => {
  const run = await startRunning();
  const lookupId = await run.send(0);

  const pending = await whileUsageIsLocked(run, async (transaction) => {
    const result = run.settle(0, lookupId);
    await waitForLockWaits(database, 1);
    await transaction
      .update(lookups)
      .set({ usageMonth: '2027-01-01' })
      .where(eq(lookups.id, lookupId));
    return { result };
  });

  expect(await pending.result).toBe(false);
  expect(await usageIn(run, december)).toMatchObject({ reservedMicros: 7000, spentMicros: 0 });
});

test('no allowance means no monthly limit', async () => {
  const run = await startRunning();

  const reservations = await Promise.all(run.rowIds.map((_, index) => run.reserve(index)));

  expect(reservations.map(({ kind }) => kind)).toEqual(['send', 'send', 'send', 'send', 'send']);
  expect(await usageIn(run, december)).toEqual({
    reservedMicros: 35_000,
    spentMicros: 0,
    allowanceMicros: null,
  });
});

test('money already spent counts towards the allowance', async () => {
  const run = await startRunning({ monthlyAllowanceMicros: 7000 });
  await run.settle(0, await run.send(0));

  expect(await run.reserve(1)).toEqual({ kind: 'no_allowance' });
  expect(await usageIn(run, december)).toMatchObject({ reservedMicros: 0, spentMicros: 7000 });
});

test('an allowance of zero stops every lookup', async () => {
  const run = await startRunning({ monthlyAllowanceMicros: 0 });

  expect(await run.reserve(0)).toEqual({ kind: 'no_allowance' });
});

test('a lookup counts only for its own workspace', async () => {
  const first = await startRunning();
  const second = await startRunning();
  await first.send(0);
  await second.send(0);

  expect(await usageIn(first, december)).toMatchObject({ reservedMicros: 7000, spentMicros: 0 });
  expect(await usageIn(second, december)).toMatchObject({ reservedMicros: 7000, spentMicros: 0 });
});
