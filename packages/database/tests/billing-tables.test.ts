import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { ensureWorkspace } from '../src/index.ts';
import {
  billingAccounts,
  creditMonths,
  noticeEmails,
  notices,
  payments,
  stripeEvents,
  workspaces,
} from '../src/schema/index.ts';
import { expectRefusal } from './expect-refusal.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

function createWorkspace() {
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: 10_000_000,
  });
}

function boughtCredits(workspaceId: string): typeof payments.$inferInsert {
  return {
    workspaceId,
    stripeInvoiceId: `in_${randomUUID()}`,
    kind: 'credits',
    creditMicros: 5_000_000,
    amountPaid: 5000,
    currency: 'usd',
    paidAt: new Date(),
  };
}

test('gives a new workspace the default limits and refuses limits out of range', async () => {
  const workspaceId = await createWorkspace();
  const own = eq(workspaces.id, workspaceId);

  expect(await database.select().from(workspaces).where(own)).toMatchObject([
    { defaultRunLimitMicros: 500_000, defaultLeadLimitMicros: 100_000, deletedAt: null },
  ]);
  await expectRefusal(
    database.update(workspaces).set({ defaultRunLimitMicros: 0 }).where(own),
    'workspaces_run_limit',
  );
  await expectRefusal(
    database.update(workspaces).set({ defaultLeadLimitMicros: 10_000_001 }).where(own),
    'workspaces_lead_limit',
  );
  await expect(
    database.update(workspaces).set({ defaultLeadLimitMicros: null }).where(own),
  ).resolves.toBeDefined();
});

test('credits an invoice once, also when it arrives several times together', async () => {
  const payment = boughtCredits(await createWorkspace());

  const saved = await Promise.all(
    Array.from({ length: 10 }, () =>
      database
        .insert(payments)
        .values(payment)
        .onConflictDoNothing({ target: payments.stripeInvoiceId })
        .returning({ id: payments.id }),
    ),
  );

  expect(saved.flat()).toHaveLength(1);
});

test('refuses a payment that would count in the wrong place', async () => {
  const payment = boughtCredits(await createWorkspace());
  const plan = { ...payment, kind: 'plan' as const, planKey: 'team', month: '2026-12-01' };
  const save = (values: typeof payments.$inferInsert) => database.insert(payments).values(values);

  await expectRefusal(save({ ...payment, month: '2026-12-01' }), 'payments_month');
  await expectRefusal(save({ ...plan, month: null }), 'payments_month');
  await expectRefusal(save({ ...plan, month: '2026-12-02' }), 'payments_month_start');
  await expectRefusal(save({ ...plan, planKey: null }), 'payments_plan');
  await expectRefusal(save({ ...payment, creditMicros: -1 }), 'payments_credits');
  await expectRefusal(save({ ...payment, reversedMicros: 5_000_001 }), 'payments_credits');
  await expect(save(plan)).resolves.toBeDefined();
});

test('refuses a frozen month that is negative or does not start on the first', async () => {
  const month = { workspaceId: await createWorkspace(), month: '2026-12-01' };
  const save = (values: Partial<typeof creditMonths.$inferInsert>) =>
    database.insert(creditMonths).values({ ...month, ...values });

  await expectRefusal(save({ month: '2026-12-31' }), 'credit_months_month');
  await expectRefusal(save({ monthlyMicros: -1 }), 'credit_months_money');
  await expectRefusal(save({ searchSpentMicros: -1 }), 'credit_months_money');
  await expectRefusal(save({ companySpentMicros: -1 }), 'credit_months_money');
  await expectRefusal(save({ signalSpentMicros: -1 }), 'credit_months_money');
});

test('ties a Stripe customer to one workspace', async () => {
  const account = { stripeCustomerId: `cus_${randomUUID()}` };
  const workspaceId = await createWorkspace();
  await database.insert(billingAccounts).values({ ...account, workspaceId });

  await expectRefusal(
    database.insert(billingAccounts).values({ ...account, workspaceId: await createWorkspace() }),
    'billing_accounts_stripeCustomerId_unique',
  );
  await expectRefusal(
    database
      .update(billingAccounts)
      .set({ subscriptionStatus: 'active' })
      .where(eq(billingAccounts.workspaceId, workspaceId)),
    'billing_accounts_subscription',
  );
});

test('records a Stripe event, a notice and its email once', async () => {
  const event = { id: 'evt_1', type: 'invoice.paid', objectId: 'in_1' };
  const notice = {
    workspaceId: await createWorkspace(),
    kind: 'low_credits' as const,
    key: 'credits:2026-12-01:10000000',
    subject: 'Fewer than 1,000 credits left',
    text: '940 credits are left.',
    path: '/settings/plan',
  };
  await database.insert(stripeEvents).values(event);
  const { id } = takeFirst(
    await database.insert(notices).values(notice).returning({ id: notices.id }),
  );
  const email = { noticeId: id, clerkUserId: 'user_1' };
  await database.insert(noticeEmails).values(email);

  await expectRefusal(database.insert(stripeEvents).values(event), 'stripe_events_pkey');
  await expectRefusal(database.insert(notices).values(notice), 'notices_workspaceId_key_unique');
  await expectRefusal(
    database.insert(noticeEmails).values(email),
    'notice_emails_notice_id_clerk_user_id_pk',
  );
  await expect(
    database.insert(notices).values({ ...notice, workspaceId: await createWorkspace() }),
  ).resolves.toBeDefined();
});
