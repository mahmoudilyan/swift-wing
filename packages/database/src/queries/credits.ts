import { and, eq, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { creditMonths, payments, workspaces, workspaceUsage } from '../schema/index.ts';
import { lockUsage, usageMonth } from './usage.ts';

export type CreditMonth = { workspaceId: string; month: string };

export type Credits = {
  freeMicros: number | null;
  monthlyMicros: number | null;
  boughtMicros: number;
  allowanceMicros: number | null;
  spentMicros: number;
  reservedMicros: number;
  searchSpentMicros: number;
};

function sumPayments(database: Pick<Database, 'select'>, { workspaceId, month }: CreditMonth) {
  const total = (filter: SQL) =>
    sql`coalesce(sum(${payments.creditMicros} - ${payments.reversedMicros}) filter (where ${filter}), 0)`.mapWith(
      Number,
    );
  return database
    .select({
      planMicros: total(sql`${payments.kind} = 'plan' and ${payments.month} = ${month}`).as(
        'plan_micros',
      ),
      partMicros: total(
        sql`${payments.kind} in ('plan_start', 'plan_change') and ${payments.month} = ${month}`,
      ).as('part_micros'),
      creditMicros: total(sql`${payments.kind} = 'credits'`).as('credit_micros'),
    })
    .from(payments)
    .where(eq(payments.workspaceId, workspaceId))
    .as('paid');
}

function sumOverflow(database: Pick<Database, 'select'>, { workspaceId, month }: CreditMonth) {
  const used = sql`${workspaceUsage.spentMicros} + ${workspaceUsage.reservedMicros}`;
  return database
    .select({
      overflowMicros: sql`coalesce(sum(greatest(0, ${used} - ${creditMonths.monthlyMicros})), 0)`
        .mapWith(Number)
        .as('overflow_micros'),
    })
    .from(creditMonths)
    .innerJoin(
      workspaceUsage,
      and(
        eq(workspaceUsage.workspaceId, creditMonths.workspaceId),
        eq(workspaceUsage.month, creditMonths.month),
      ),
    )
    .where(and(eq(creditMonths.workspaceId, workspaceId), ne(creditMonths.month, month)))
    .as('other_months');
}

function findAllowance({
  deletedAt,
  monthlyMicros,
  boughtMicros,
}: Pick<Credits, 'boughtMicros' | 'monthlyMicros'> & { deletedAt: Date | null }) {
  if (deletedAt !== null) {
    return 0;
  }
  return monthlyMicros === null ? null : Math.max(0, monthlyMicros + boughtMicros);
}

export async function findCredits(
  database: Pick<Database, 'select'>,
  request: CreditMonth,
): Promise<Credits | undefined> {
  const { workspaceId, month } = request;
  const paid = sumPayments(database, request);
  const otherMonths = sumOverflow(database, request);
  const [found] = await database
    .select({
      freeMicros: workspaces.monthlyAllowanceMicros,
      deletedAt: workspaces.deletedAt,
      planMicros: paid.planMicros,
      partMicros: paid.partMicros,
      creditMicros: paid.creditMicros,
      overflowMicros: otherMonths.overflowMicros,
      spentMicros: workspaceUsage.spentMicros,
      reservedMicros: workspaceUsage.reservedMicros,
      searchSpentMicros: creditMonths.searchSpentMicros,
    })
    .from(workspaces)
    .crossJoin(paid)
    .crossJoin(otherMonths)
    .leftJoin(
      workspaceUsage,
      and(eq(workspaceUsage.workspaceId, workspaces.id), eq(workspaceUsage.month, month)),
    )
    .leftJoin(
      creditMonths,
      and(eq(creditMonths.workspaceId, workspaces.id), eq(creditMonths.month, month)),
    )
    .where(eq(workspaces.id, workspaceId));
  if (found === undefined) {
    return undefined;
  }
  const { freeMicros, planMicros, partMicros, creditMicros, overflowMicros } = found;
  const monthlyMicros = freeMicros === null ? null : Math.max(freeMicros, planMicros) + partMicros;
  const boughtMicros = creditMicros - overflowMicros;
  return {
    freeMicros,
    monthlyMicros,
    boughtMicros,
    allowanceMicros: findAllowance({ deletedAt: found.deletedAt, monthlyMicros, boughtMicros }),
    spentMicros: found.spentMicros ?? 0,
    reservedMicros: found.reservedMicros ?? 0,
    searchSpentMicros: found.searchSpentMicros ?? 0,
  };
}

export async function workspaceAllowance(
  database: Pick<Database, 'select'>,
  request: CreditMonth,
): Promise<number | null> {
  const credits = await findCredits(database, request);
  if (credits === undefined) {
    throw new Error('The workspace does not exist');
  }
  return credits.allowanceMicros;
}

export async function findUsage(
  database: Pick<Database, 'select'>,
  { workspaceId, at }: { workspaceId: string; at: Date },
) {
  const credits = await findCredits(database, { workspaceId, month: usageMonth(at) });
  if (credits === undefined) {
    return undefined;
  }
  const { reservedMicros, spentMicros, allowanceMicros } = credits;
  return { reservedMicros, spentMicros, allowanceMicros };
}

function monthBefore(month: string) {
  const start = new Date(`${month}T00:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() - 1);
  return usageMonth(start);
}

export async function lockCredits(
  transaction: Transaction,
  request: CreditMonth,
): Promise<Credits> {
  const { workspaceId, month } = request;
  await lockUsage(transaction, { workspaceId, month: monthBefore(month) });
  await lockUsage(transaction, request);
  const credits = await findCredits(transaction, request);
  if (credits === undefined) {
    throw new Error('The workspace does not exist');
  }
  const { monthlyMicros } = credits;
  await transaction
    .insert(creditMonths)
    .values({ workspaceId, month, monthlyMicros })
    .onConflictDoUpdate({
      target: [creditMonths.workspaceId, creditMonths.month],
      set: { monthlyMicros },
      setWhere: sql`${creditMonths.monthlyMicros} is distinct from excluded.monthly_micros`,
    });
  return credits;
}

export function fitsAllowance(
  { allowanceMicros, spentMicros, reservedMicros }: Credits,
  micros: number,
) {
  return allowanceMicros === null || spentMicros + reservedMicros + micros <= allowanceMicros;
}

export async function addUsage(
  transaction: Transaction,
  { workspaceId, month }: CreditMonth,
  { reservedMicros, spentMicros }: Pick<Credits, 'reservedMicros' | 'spentMicros'>,
) {
  await transaction
    .update(workspaceUsage)
    .set({
      reservedMicros: sql`${workspaceUsage.reservedMicros} + ${reservedMicros}`,
      spentMicros: sql`${workspaceUsage.spentMicros} + ${spentMicros}`,
    })
    .where(and(eq(workspaceUsage.workspaceId, workspaceId), eq(workspaceUsage.month, month)));
}

export async function reserveSearchCredits(
  transaction: Transaction,
  { micros, ...request }: CreditMonth & { micros: number },
): Promise<boolean> {
  if (!fitsAllowance(await lockCredits(transaction, request), micros)) {
    return false;
  }
  await addUsage(transaction, request, { reservedMicros: micros, spentMicros: 0 });
  return true;
}

export async function settleSearchCredits(
  transaction: Transaction,
  {
    releasedMicros,
    spentMicros,
    ...request
  }: CreditMonth & { releasedMicros: number; spentMicros: number },
): Promise<void> {
  await lockUsage(transaction, request);
  await addUsage(transaction, request, { reservedMicros: -releasedMicros, spentMicros });
  const { rowCount } = await transaction
    .update(creditMonths)
    .set({ searchSpentMicros: sql`${creditMonths.searchSpentMicros} + ${spentMicros}` })
    .where(
      and(eq(creditMonths.workspaceId, request.workspaceId), eq(creditMonths.month, request.month)),
    );
  if (rowCount !== 1) {
    throw new Error('Search credits were settled without a reservation');
  }
}
