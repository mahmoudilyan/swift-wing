import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, micros, now } from './columns.ts';
import { workspaces } from './workspace.ts';

export const paymentKind = pgEnum('payment_kind', ['plan', 'plan_start', 'plan_change', 'credits']);
export const noticeKind = pgEnum('notice_kind', [
  'run_finished',
  'run_paused',
  'failure',
  'low_credits',
  'first_visit',
]);

export const creditMonths = pgTable(
  'credit_months',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    month: date().notNull(),
    monthlyMicros: micros(),
    searchSpentMicros: micros().notNull().default(0),
    companySpentMicros: micros().notNull().default(0),
    signalSpentMicros: micros().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.month] }),
    check('credit_months_month', sql`extract(day from ${t.month}) = 1`),
    check(
      'credit_months_money',
      sql`least(coalesce(${t.monthlyMicros}, 0), ${t.searchSpentMicros}, ${t.companySpentMicros}, ${t.signalSpentMicros}) >= 0`,
    ),
  ],
);

export const billingAccounts = pgTable(
  'billing_accounts',
  {
    workspaceId: uuid()
      .primaryKey()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    stripeCustomerId: text().notNull().unique(),
    stripeSubscriptionId: text().unique(),
    subscriptionStatus: text(),
    planKey: text(),
    currentPeriodEnd: instant(),
    cancelsAt: instant(),
    paymentMethodId: text(),
    paymentMethodType: text(),
    cardBrand: text(),
    cardLastFour: text(),
    openInvoiceId: text(),
    syncedAt: instant(),
    createdAt: now(),
  },
  (t) => [
    check(
      'billing_accounts_subscription',
      sql`(${t.stripeSubscriptionId} is null) = (${t.subscriptionStatus} is null)`,
    ),
    index().on(t.syncedAt),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    stripeInvoiceId: text().notNull().unique(),
    kind: paymentKind().notNull(),
    month: date(),
    planKey: text(),
    planName: text(),
    previousPlanName: text(),
    creditMicros: micros().notNull(),
    reversedMicros: micros().notNull().default(0),
    amountPaid: bigint({ mode: 'number' }).notNull(),
    amountRefunded: bigint({ mode: 'number' }).notNull().default(0),
    currency: text().notNull(),
    paidAt: instant().notNull(),
    createdAt: now(),
  },
  (t) => [
    index().on(t.workspaceId, t.paidAt),
    index().on(t.workspaceId, t.month),
    check('payments_month', sql`(${t.kind} = 'credits') = (${t.month} is null)`),
    check('payments_month_start', sql`extract(day from ${t.month}) = 1`),
    check('payments_plan', sql`(${t.kind} = 'credits') = (${t.planKey} is null)`),
    check(
      'payments_credits',
      sql`${t.creditMicros} >= 0 and ${t.reversedMicros} between 0 and ${t.creditMicros}`,
    ),
  ],
);

export const stripeEvents = pgTable(
  'stripe_events',
  {
    id: text().primaryKey(),
    type: text().notNull(),
    objectId: text().notNull(),
    customerId: text(),
    receivedAt: now(),
    processedAt: instant(),
    attemptCount: integer().notNull().default(0),
  },
  (t) => [
    index('stripe_events_open')
      .on(t.receivedAt)
      .where(sql`${t.processedAt} is null`),
  ],
);

export const emailChoices = pgTable(
  'email_choices',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    clerkUserId: text().notNull(),
    runFinished: boolean().notNull().default(false),
    runPaused: boolean().notNull().default(true),
    failure: boolean().notNull().default(true),
    lowCredits: boolean().notNull().default(true),
    firstVisit: boolean().notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.clerkUserId] })],
);

export const notices = pgTable(
  'notices',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    kind: noticeKind().notNull(),
    key: text().notNull(),
    subject: text().notNull(),
    text: text().notNull(),
    path: text().notNull(),
    createdAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    unique().on(t.workspaceId, t.key),
    index('notices_open')
      .on(t.createdAt)
      .where(sql`${t.finishedAt} is null`),
  ],
);

export const noticeEmails = pgTable(
  'notice_emails',
  {
    noticeId: uuid()
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    clerkUserId: text().notNull(),
    sentAt: instant(),
  },
  (t) => [primaryKey({ columns: [t.noticeId, t.clerkUserId] })],
);
