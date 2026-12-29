import { sql } from 'drizzle-orm';
import { check, date, index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { id, instant, micros, now } from './columns.ts';
import { trackedSignals } from './tracked-signal.ts';

export type JobCheckProgress = {
  since: string;
  from: string;
  to: string;
  passed: string;
  postsRead: number;
  batch: {
    companies: string[];
    last: string;
    question: 'title' | 'text';
    from: string;
    readTo: string;
    cursor: string | null;
    limit: number;
    paidFailures: number;
  } | null;
};

export const signalSchedules = pgTable(
  'signal_schedules',
  {
    signalId: uuid()
      .primaryKey()
      .references(() => trackedSignals.id, { onDelete: 'cascade' }),
    nextCheckAt: instant().notNull(),
    readUntil: instant(),
    checkedAt: instant(),
    progress: jsonb().$type<JobCheckProgress>(),
    claimId: uuid(),
    claimedUntil: instant(),
  },
  (t) => [
    index().on(t.nextCheckAt),
    check('signal_schedules_claim', sql`(${t.claimId} is null) = (${t.claimedUntil} is null)`),
  ],
);

export const signalSourceDays = pgTable(
  'signal_source_days',
  {
    day: date().primaryKey(),
    spentMicros: micros().notNull().default(0),
    stoppedAt: instant(),
  },
  (t) => [check('signal_source_days_money', sql`${t.spentMicros} >= 0`)],
);

export const signalSourceCalls = pgTable(
  'signal_source_calls',
  {
    id: id(),
    day: date()
      .notNull()
      .references(() => signalSourceDays.day, { onDelete: 'cascade' }),
    source: text().notNull(),
    reservedMicros: micros().notNull(),
    costMicros: micros(),
    createdAt: now(),
    settledAt: instant(),
  },
  (t) => [
    index().on(t.day),
    index().on(t.createdAt),
    check(
      'signal_source_calls_money',
      sql`${t.reservedMicros} >= 0 and coalesce(${t.costMicros}, 0) >= 0`,
    ),
    check(
      'signal_source_calls_settled',
      sql`${t.costMicros} is null or ${t.settledAt} is not null`,
    ),
  ],
);
