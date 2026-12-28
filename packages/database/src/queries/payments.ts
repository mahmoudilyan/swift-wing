import { and, asc, desc, eq, inArray, isNull, lt, notExists, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { billingAccounts, payments, workspaces } from '../schema/index.ts';
import { lockCredits } from './credits.ts';

export type BillingAccount = typeof billingAccounts.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type NewPayment = Omit<
  typeof payments.$inferInsert,
  'createdAt' | 'id' | 'reversedMicros' | 'workspaceId'
>;
export type AccountState = Pick<
  BillingAccount,
  | 'cancelsAt'
  | 'cardBrand'
  | 'cardLastFour'
  | 'currentPeriodEnd'
  | 'openInvoiceId'
  | 'paymentMethodId'
  | 'paymentMethodType'
  | 'planKey'
  | 'stripeSubscriptionId'
  | 'subscriptionStatus'
>;

const planKinds = ['plan', 'plan_start', 'plan_change'] as const;

export async function findBillingAccount(
  database: Pick<Database, 'select'>,
  workspaceId: string,
): Promise<BillingAccount | undefined> {
  const [account] = await database
    .select()
    .from(billingAccounts)
    .where(eq(billingAccounts.workspaceId, workspaceId));
  return account;
}

export async function createBillingAccount(
  database: Pick<Database, 'insert' | 'select'>,
  account: { workspaceId: string; stripeCustomerId: string },
): Promise<BillingAccount> {
  await database.insert(billingAccounts).values(account).onConflictDoNothing();
  const saved = await findBillingAccount(database, account.workspaceId);
  if (saved === undefined) {
    throw new Error('The billing account was not created');
  }
  return saved;
}

export async function findWorkspaceByCustomer(
  database: Pick<Database, 'select'>,
  stripeCustomerId: string,
) {
  const [found] = await database
    .select({ id: workspaces.id, name: workspaces.name })
    .from(billingAccounts)
    .innerJoin(workspaces, eq(workspaces.id, billingAccounts.workspaceId))
    .where(eq(billingAccounts.stripeCustomerId, stripeCustomerId));
  return found;
}

export async function findMonthPlan(
  database: Pick<Database, 'select'>,
  { workspaceId, month }: { workspaceId: string; month: string },
) {
  const [plan] = await database
    .select({ key: payments.planKey, name: payments.planName })
    .from(payments)
    .where(
      and(
        eq(payments.workspaceId, workspaceId),
        eq(payments.month, month),
        inArray(payments.kind, planKinds),
      ),
    )
    .orderBy(desc(payments.paidAt), desc(payments.id))
    .limit(1);
  const key = plan?.key ?? null;
  return key === null ? undefined : { key, name: plan?.name ?? key };
}

async function saveAccount(
  transaction: Transaction,
  { workspaceId, readAt, account }: { workspaceId: string; readAt: Date; account: AccountState },
) {
  const [before] = await transaction
    .select({ planKey: billingAccounts.planKey, syncedAt: billingAccounts.syncedAt })
    .from(billingAccounts)
    .where(eq(billingAccounts.workspaceId, workspaceId))
    .for('update');
  if (before === undefined) {
    throw new Error('The workspace has no billing account');
  }
  if (before.syncedAt !== null && before.syncedAt > readAt) {
    return false;
  }
  await transaction
    .update(billingAccounts)
    .set({ ...account, syncedAt: readAt })
    .where(eq(billingAccounts.workspaceId, workspaceId));
  return before.planKey !== account.planKey;
}

type SavePayments = {
  workspaceId: string;
  readAt: Date;
  account: AccountState;
  invoiceIds: readonly string[];
  readPayment: (invoiceId: string, saved: readonly NewPayment[]) => NewPayment | undefined;
};

async function freezePaidMonths(
  transaction: Transaction,
  { workspaceId, inserted }: { workspaceId: string; inserted: readonly NewPayment[] },
) {
  const months = new Set(inserted.flatMap(({ month }) => month ?? []));
  for (const month of [...months].toSorted()) {
    await lockCredits(transaction, { workspaceId, month });
  }
}

export function savePayments(
  database: Database,
  { workspaceId, readAt, account, invoiceIds, readPayment }: SavePayments,
): Promise<{ inserted: NewPayment[]; hasPlanChanged: boolean }> {
  return database.transaction(async (transaction) => {
    const hasPlanChanged = await saveAccount(transaction, { workspaceId, readAt, account });
    const saved: NewPayment[] = await transaction
      .select()
      .from(payments)
      .where(eq(payments.workspaceId, workspaceId))
      .orderBy(asc(payments.paidAt), asc(payments.id));
    const known = new Set(saved.map(({ stripeInvoiceId }) => stripeInvoiceId));
    const inserted: NewPayment[] = [];
    for (const invoiceId of invoiceIds.filter((id) => !known.has(id))) {
      const payment = readPayment(invoiceId, saved);
      if (payment !== undefined) {
        await transaction.insert(payments).values({ ...payment, workspaceId });
        saved.push(payment);
        inserted.push(payment);
      }
    }
    await freezePaidMonths(transaction, { workspaceId, inserted });
    return { inserted, hasPlanChanged };
  });
}

export async function reversePayment(
  database: Pick<Database, 'update'>,
  { stripeInvoiceId, amountRefunded }: { stripeInvoiceId: string; amountRefunded: number },
): Promise<boolean> {
  const refunded = sql`least(${payments.amountPaid}, greatest(${payments.amountRefunded}, ${amountRefunded}::bigint))`;
  const { rowCount } = await database
    .update(payments)
    .set({
      amountRefunded: refunded,
      reversedMicros: sql`case when ${payments.amountPaid} = 0 then ${payments.reversedMicros}
        else floor(${payments.creditMicros}::numeric * ${refunded} / ${payments.amountPaid})::bigint end`,
    })
    .where(eq(payments.stripeInvoiceId, stripeInvoiceId));
  return rowCount === 1;
}

export function listPayments(
  database: Pick<Database, 'select'>,
  { workspaceId, limit }: { workspaceId: string; limit: number },
): Promise<Payment[]> {
  return database
    .select()
    .from(payments)
    .where(eq(payments.workspaceId, workspaceId))
    .orderBy(desc(payments.paidAt), desc(payments.id))
    .limit(limit);
}

export async function findPayment(
  database: Pick<Database, 'select'>,
  { workspaceId, ...key }: { workspaceId: string } & ({ id: string } | { stripeInvoiceId: string }),
): Promise<Payment | undefined> {
  const [payment] = await database
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.workspaceId, workspaceId),
        'id' in key ? eq(payments.id, key.id) : eq(payments.stripeInvoiceId, key.stripeInvoiceId),
      ),
    );
  return payment;
}

export async function listAccountsToSync(
  database: Pick<Database, 'select'>,
  {
    month,
    syncedBefore,
    unpaidSyncedBefore,
    limit,
  }: { month: string; syncedBefore: Date; unpaidSyncedBefore: Date; limit: number },
): Promise<string[]> {
  const planPayment = database
    .select({ id: payments.id })
    .from(payments)
    .where(
      and(
        eq(payments.workspaceId, billingAccounts.workspaceId),
        eq(payments.month, month),
        inArray(payments.kind, ['plan', 'plan_start']),
      ),
    );
  const found = await database
    .select({ stripeCustomerId: billingAccounts.stripeCustomerId })
    .from(billingAccounts)
    .where(
      or(
        isNull(billingAccounts.syncedAt),
        lt(billingAccounts.syncedAt, syncedBefore),
        and(
          inArray(billingAccounts.subscriptionStatus, ['active', 'past_due', 'unpaid']),
          lt(billingAccounts.syncedAt, unpaidSyncedBefore),
          notExists(planPayment),
        ),
      ),
    )
    .orderBy(sql`${billingAccounts.syncedAt} nulls first`)
    .limit(limit);
  return found.map(({ stripeCustomerId }) => stripeCustomerId);
}

export async function postponeSync(
  database: Pick<Database, 'update'>,
  { stripeCustomerId, at }: { stripeCustomerId: string; at: Date },
): Promise<void> {
  await database
    .update(billingAccounts)
    .set({ syncedAt: at })
    .where(eq(billingAccounts.stripeCustomerId, stripeCustomerId));
}
