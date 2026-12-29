import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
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
  companySpentMicros: number;
  signalSpentMicros: number;
};
type ChosenMonth = { workspaceIds: readonly string[]; month: string };

function sumPayments(database: Pick<Database, 'select'>, { workspaceIds, month }: ChosenMonth) {
  const total = (filter: SQL) =>
    sql`coalesce(sum(${payments.creditMicros} - ${payments.reversedMicros}) filter (where ${filter}), 0)`.mapWith(
      Number,
    );
  return database
    .select({
      workspaceId: payments.workspaceId,
      planMicros: total(sql`${payments.kind} = 'plan' and ${payments.month} = ${month}`).as(
        'plan_micros',
      ),
      partMicros: total(
        sql`${payments.kind} in ('plan_start', 'plan_change') and ${payments.month} = ${month}`,
      ).as('part_micros'),
      creditMicros: total(sql`${payments.kind} = 'credits'`).as('credit_micros'),
    })
    .from(payments)
    .where(inArray(payments.workspaceId, [...workspaceIds]))
    .groupBy(payments.workspaceId)
    .as('paid');
}

function sumOverflow(database: Pick<Database, 'select'>, { workspaceIds, month }: ChosenMonth) {
  const used = sql`${workspaceUsage.spentMicros} + ${workspaceUsage.reservedMicros}`;
  return database
    .select({
      workspaceId: creditMonths.workspaceId,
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
    .where(and(inArray(creditMonths.workspaceId, [...workspaceIds]), ne(creditMonths.month, month)))
    .groupBy(creditMonths.workspaceId)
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

export async function listCredits(
  database: Pick<Database, 'select'>,
  request: ChosenMonth,
): Promise<Map<string, Credits>> {
  const { workspaceIds, month } = request;
  if (workspaceIds.length === 0) {
    return new Map();
  }
  const paid = sumPayments(database, request);
  const otherMonths = sumOverflow(database, request);
  const orNothing = (amount: AnyColumn | SQL.Aliased) =>
    sql`coalesce(${amount}, 0)`.mapWith(Number);
  const rows = await database
    .select({
      workspaceId: workspaces.id,
      freeMicros: workspaces.monthlyAllowanceMicros,
      deletedAt: workspaces.deletedAt,
      planMicros: orNothing(paid.planMicros),
      partMicros: orNothing(paid.partMicros),
      creditMicros: orNothing(paid.creditMicros),
      overflowMicros: orNothing(otherMonths.overflowMicros),
      spent: {
        spentMicros: orNothing(workspaceUsage.spentMicros),
        reservedMicros: orNothing(workspaceUsage.reservedMicros),
        searchSpentMicros: orNothing(creditMonths.searchSpentMicros),
        companySpentMicros: orNothing(creditMonths.companySpentMicros),
        signalSpentMicros: orNothing(creditMonths.signalSpentMicros),
      },
    })
    .from(workspaces)
    .leftJoin(paid, eq(paid.workspaceId, workspaces.id))
    .leftJoin(otherMonths, eq(otherMonths.workspaceId, workspaces.id))
    .leftJoin(
      workspaceUsage,
      and(eq(workspaceUsage.workspaceId, workspaces.id), eq(workspaceUsage.month, month)),
    )
    .leftJoin(
      creditMonths,
      and(eq(creditMonths.workspaceId, workspaces.id), eq(creditMonths.month, month)),
    )
    .where(inArray(workspaces.id, [...workspaceIds]));
  return new Map(
    rows.map(({ workspaceId, freeMicros, deletedAt, planMicros, spent, ...rest }) => {
      const monthlyMicros =
        freeMicros === null ? null : Math.max(freeMicros, planMicros) + rest.partMicros;
      const boughtMicros = rest.creditMicros - rest.overflowMicros;
      const allowanceMicros = findAllowance({ deletedAt, monthlyMicros, boughtMicros });
      return [workspaceId, { freeMicros, monthlyMicros, boughtMicros, allowanceMicros, ...spent }];
    }),
  );
}

export async function findCredits(
  database: Pick<Database, 'select'>,
  { workspaceId, month }: CreditMonth,
): Promise<Credits | undefined> {
  const found = await listCredits(database, { workspaceIds: [workspaceId], month });
  return found.get(workspaceId);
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

export async function releaseSearchCredits(
  transaction: Transaction,
  { micros, ...request }: CreditMonth & { micros: number },
): Promise<void> {
  await lockUsage(transaction, request);
  await addUsage(transaction, request, { reservedMicros: -micros, spentMicros: 0 });
}

const spentColumns = {
  people: 'searchSpentMicros',
  companies: 'companySpentMicros',
  signals: 'signalSpentMicros',
} as const;

async function addMonthSpending(
  transaction: Transaction,
  { workspaceId, month }: CreditMonth,
  { kind, spentMicros }: { kind: keyof typeof spentColumns; spentMicros: number },
) {
  const column = spentColumns[kind];
  const { rowCount } = await transaction
    .update(creditMonths)
    .set({ [column]: sql`${creditMonths[column]} + ${spentMicros}` })
    .where(and(eq(creditMonths.workspaceId, workspaceId), eq(creditMonths.month, month)));
  if (rowCount !== 1) {
    throw new Error('Credits were spent without a reservation');
  }
}

export async function settleSearchCredits(
  transaction: Transaction,
  {
    kind,
    releasedMicros,
    spentMicros,
    ...request
  }: CreditMonth & { kind: 'people' | 'companies'; releasedMicros: number; spentMicros: number },
): Promise<void> {
  await lockUsage(transaction, request);
  await addUsage(transaction, request, { reservedMicros: -releasedMicros, spentMicros });
  await addMonthSpending(transaction, request, { kind, spentMicros });
}

export async function spendSignalCredits(
  transaction: Transaction,
  { spentMicros, ...request }: CreditMonth & { spentMicros: number },
): Promise<void> {
  await addUsage(transaction, request, { reservedMicros: 0, spentMicros });
  await addMonthSpending(transaction, request, { kind: 'signals', spentMicros });
}
