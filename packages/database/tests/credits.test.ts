import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  ensureWorkspace,
  findCredits,
  listCredits,
  lockCredits,
  releaseSearchCredits,
  reserveSearchCredits,
  settleSearchCredits,
  spendSignalCredits,
  workspaceAllowance,
} from '../src/index.ts';
import { creditMonths, payments, workspaces, workspaceUsage } from '../src/schema/index.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { december as inDecember, january as inJanuary, startRunningRun } from './running-run.ts';

const database = await openTestDatabase();
const november = '2026-11-01';
const december = '2026-12-01';
const january = '2027-01-01';
const february = '2027-02-01';

function createWorkspace(monthlyAllowanceMicros: number | null) {
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros,
  });
}

type Payment = Pick<typeof payments.$inferInsert, 'kind' | 'month' | 'reversedMicros'>;

async function pay(workspaceId: string, creditMicros: number, payment: Payment) {
  await database.insert(payments).values({
    workspaceId,
    stripeInvoiceId: `in_${randomUUID()}`,
    planKey: payment.kind === 'credits' ? null : 'growth',
    creditMicros,
    amountPaid: 100,
    currency: 'usd',
    paidAt: new Date(),
    ...payment,
  });
}

function reserve(workspaceId: string, month: string, micros: number) {
  return database.transaction((transaction) =>
    reserveSearchCredits(transaction, { workspaceId, month, micros }),
  );
}

function settle(workspaceId: string, month: string, releasedMicros: number, spentMicros: number) {
  return database.transaction((transaction) =>
    settleSearchCredits(transaction, {
      kind: 'people',
      ...{ workspaceId, month, releasedMicros, spentMicros },
    }),
  );
}

async function spend(workspaceId: string, month: string, micros: number) {
  expect(await reserve(workspaceId, month, micros)).toBe(true);
  await settle(workspaceId, month, micros, micros);
}

function changeAllowance(workspaceId: string, monthlyAllowanceMicros: number | null) {
  return database
    .update(workspaces)
    .set({ monthlyAllowanceMicros })
    .where(eq(workspaces.id, workspaceId));
}

test('a plan replaces the free credits, and parts of a month add to them', async () => {
  const workspaceId = await createWorkspace(1000);
  expect(await workspaceAllowance(database, { workspaceId, month: december })).toBe(1000);

  await pay(workspaceId, 400, { kind: 'plan_start', month: december });
  expect(await workspaceAllowance(database, { workspaceId, month: december })).toBe(1400);

  await pay(workspaceId, 5000, { kind: 'plan', month: december });
  await pay(workspaceId, 900, { kind: 'plan_change', month: december, reversedMicros: 300 });
  await pay(workspaceId, 7000, { kind: 'plan', month: january });
  expect(await workspaceAllowance(database, { workspaceId, month: december })).toBe(6000);
  expect(await workspaceAllowance(database, { workspaceId, month: january })).toBe(7000);
  expect(await workspaceAllowance(database, { workspaceId, month: february })).toBe(1000);
});

test('no allowance stays without a limit whatever is bought', async () => {
  const workspaceId = await createWorkspace(null);
  await pay(workspaceId, 5000, { kind: 'credits' });

  expect(await findCredits(database, { workspaceId, month: december })).toMatchObject({
    monthlyMicros: null,
    boughtMicros: 5000,
    allowanceMicros: null,
  });
});

test('has no credits for a workspace that does not exist', async () => {
  const request = { workspaceId: randomUUID(), month: december };

  expect(await findCredits(database, request)).toBeUndefined();
  await expect(workspaceAllowance(database, request)).rejects.toThrow('does not exist');
});

test('bought credits are used after those of the month and carry over', async () => {
  const workspaceId = await createWorkspace(10_000);
  await pay(workspaceId, 5000, { kind: 'credits' });

  await spend(workspaceId, december, 12_000);

  expect(await findCredits(database, { workspaceId, month: january })).toEqual({
    freeMicros: 10_000,
    monthlyMicros: 10_000,
    boughtMicros: 3000,
    allowanceMicros: 13_000,
    spentMicros: 0,
    reservedMicros: 0,
    searchSpentMicros: 0,
    companySpentMicros: 0,
    signalSpentMicros: 0,
  });
  await spend(workspaceId, january, 1000);
  expect(await workspaceAllowance(database, { workspaceId, month: february })).toBe(13_000);
});

test('changing the free amount does not reopen an earlier month', async () => {
  const workspaceId = await createWorkspace(10_000);
  await pay(workspaceId, 5000, { kind: 'credits' });
  await spend(workspaceId, december, 12_000);

  await changeAllowance(workspaceId, 1000);

  expect(await findCredits(database, { workspaceId, month: january })).toMatchObject({
    monthlyMicros: 1000,
    boughtMicros: 3000,
  });
});

test('a month without a limit never counts against bought credits', async () => {
  const workspaceId = await createWorkspace(null);
  await spend(workspaceId, december, 50_000);

  await changeAllowance(workspaceId, 1000);
  await pay(workspaceId, 5000, { kind: 'credits' });

  expect(await workspaceAllowance(database, { workspaceId, month: january })).toBe(6000);
});

test('refunding used credits lowers the next month, never below zero', async () => {
  const workspaceId = await createWorkspace(1000);
  await pay(workspaceId, 5000, { kind: 'credits', reversedMicros: 5000 });
  await database.insert(workspaceUsage).values({ workspaceId, month: december, spentMicros: 6000 });
  await database.insert(creditMonths).values({ workspaceId, month: december, monthlyMicros: 1000 });

  expect(await findCredits(database, { workspaceId, month: january })).toMatchObject({
    boughtMicros: -5000,
    allowanceMicros: 0,
  });
  expect(await reserve(workspaceId, january, 1)).toBe(false);
});

test('search credits move from reserved to spent and are counted apart', async () => {
  const workspaceId = await createWorkspace(10_000);

  expect(await reserve(workspaceId, december, 8000)).toBe(true);
  expect(await reserve(workspaceId, december, 2001)).toBe(false);
  await settle(workspaceId, december, 3000, 2500);

  expect(await findCredits(database, { workspaceId, month: december })).toMatchObject({
    reservedMicros: 5000,
    spentMicros: 2500,
    searchSpentMicros: 2500,
  });
});

test('people from search, company lists and signals are counted apart', async () => {
  const workspaceId = await createWorkspace(20_000);
  const month = december;

  await database.transaction(async (transaction) => {
    await reserveSearchCredits(transaction, { workspaceId, month, micros: 9000 });
    const spent = { workspaceId, month, releasedMicros: 4000 };
    await settleSearchCredits(transaction, { ...spent, kind: 'people', spentMicros: 3000 });
    await settleSearchCredits(transaction, { ...spent, kind: 'companies', spentMicros: 4000 });
    await spendSignalCredits(transaction, { workspaceId, month, spentMicros: 1000 });
    await releaseSearchCredits(transaction, { workspaceId, month, micros: 1000 });
  });

  expect(await findCredits(database, { workspaceId, month })).toMatchObject({
    reservedMicros: 0,
    spentMicros: 8000,
    searchSpentMicros: 3000,
    companySpentMicros: 4000,
    signalSpentMicros: 1000,
  });
});

test('reads the credits of many workspaces as it reads them one by one', async () => {
  const limited = await createWorkspace(10_000);
  const free = await createWorkspace(null);
  const paying = await createWorkspace(1000);
  await pay(paying, 5000, { kind: 'plan', month: december });
  await pay(paying, 700, { kind: 'credits' });
  await spend(limited, november, 12_000 - 2000);
  await spend(limited, december, 4000);
  const workspaceIds = [limited, free, paying, randomUUID()];

  const credits = await listCredits(database, { workspaceIds, month: december });

  expect(credits.size).toBe(3);
  for (const workspaceId of [limited, free, paying]) {
    expect(credits.get(workspaceId)).toEqual(
      await findCredits(database, { workspaceId, month: december }),
    );
  }
  expect(credits.get(paying)).toMatchObject({ allowanceMicros: 5700 });
  expect(credits.get(limited)).toMatchObject({ allowanceMicros: 10_000, spentMicros: 4000 });
  expect(await listCredits(database, { workspaceIds: [], month: december })).toEqual(new Map());
});

test('refuses to settle what was never reserved', async () => {
  const workspaceId = await createWorkspace(null);

  await expect(settle(workspaceId, december, 0, 1000)).rejects.toThrow('without a reservation');
  expect(await findCredits(database, { workspaceId, month: december })).toMatchObject({
    spentMicros: 0,
  });
});

test('locks last month and this one, and writes down what the month gave', async () => {
  const workspaceId = await createWorkspace(1000);

  const pending = await database.transaction(async (transaction) => {
    const credits = await lockCredits(transaction, { workspaceId, month: december });
    expect(credits.allowanceMicros).toBe(1000);
    const result = reserve(workspaceId, january, 1000);
    await waitForLockWaits(database, 1);
    return { result };
  });

  expect(await pending.result).toBe(true);
  const months = await database
    .select({ month: workspaceUsage.month })
    .from(workspaceUsage)
    .where(eq(workspaceUsage.workspaceId, workspaceId))
    .orderBy(workspaceUsage.month);
  expect(months.map(({ month }) => month)).toEqual([november, december, january]);
  const [frozen] = await database
    .select()
    .from(creditMonths)
    .where(and(eq(creditMonths.workspaceId, workspaceId), eq(creditMonths.month, december)));
  expect(frozen).toMatchObject({ monthlyMicros: 1000 });
});

test('600 reservations around the turn of the month never spend a bought credit twice', async () => {
  const workspaceId = await createWorkspace(50_000);
  await pay(workspaceId, 100_000, { kind: 'credits' });

  const results = await Promise.all(
    Array.from({ length: 600 }, (_, index) =>
      reserve(workspaceId, index % 2 === 0 ? december : january, 1000),
    ),
  );

  expect(results.filter(Boolean)).toHaveLength(200);
  const inEach = await Promise.all(
    [december, january].map((month) => findCredits(database, { workspaceId, month })),
  );
  const used = inEach.map((credits) => credits?.reservedMicros ?? 0);
  expect(used.reduce((total, micros) => total + micros, 0)).toBe(200_000);
  expect(await workspaceAllowance(database, { workspaceId, month: february })).toBe(50_000);
});

test('200 lookups and searches at once never exceed the allowance', async () => {
  const run = await startRunningRun(database, { rowCount: 100, monthlyAllowanceMicros: 100_000 });
  const { workspaceId } = run;

  const [lookups, searches] = await Promise.all([
    Promise.all(run.rowIds.map((_, index) => run.reserve(index, { priceMicros: 1000 }))),
    Promise.all(run.rowIds.map(() => reserve(workspaceId, december, 1000))),
  ]);

  const sent = lookups.filter(({ kind }) => kind === 'send').length;
  expect(lookups.every(({ kind }) => kind === 'send' || kind === 'no_allowance')).toBe(true);
  expect(sent + searches.filter(Boolean).length).toBe(100);
  expect(await findCredits(database, { workspaceId, month: december })).toMatchObject({
    reservedMicros: 100_000,
    spentMicros: 0,
  });
});

test('a lookup spends bought credits once the month is used up', async () => {
  const run = await startRunningRun(database, { monthlyAllowanceMicros: 7000 });
  const { workspaceId } = run;
  await pay(workspaceId, 7000, { kind: 'credits' });
  await run.send(0, { at: inDecember });
  await run.send(1, { at: inDecember });

  expect(await run.reserve(2, { at: inDecember })).toEqual({ kind: 'no_allowance' });
  expect(await run.reserve(2, { at: inJanuary })).toMatchObject({ kind: 'send' });
  expect(await run.reserve(3, { at: inJanuary })).toEqual({ kind: 'no_allowance' });
});
