import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, now } from './columns.ts';

const dollars = () => bigint({ mode: 'number' });

export const fundingCompanies = pgTable(
  'funding_companies',
  {
    domain: text().primaryKey(),
    searchedAt: instant(),
    nextCheckAt: now(),
    claimId: uuid(),
    claimedUntil: instant(),
  },
  (t) => [
    index().on(t.nextCheckAt),
    check('funding_companies_domain', sql`char_length(${t.domain}) between 1 and 253`),
    check('funding_companies_claim', sql`(${t.claimId} is null) = (${t.claimedUntil} is null)`),
  ],
);

export const fundingRounds = pgTable(
  'funding_rounds',
  {
    id: id(),
    domain: text()
      .notNull()
      .references(() => fundingCompanies.domain, { onDelete: 'cascade' }),
    sourceId: text().notNull(),
    round: text().notNull(),
    amountDollars: dollars(),
    happenedOn: date().notNull(),
    investors: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    link: text().notNull(),
    publishedAt: instant().notNull(),
    confirmedAt: instant().notNull(),
    deliveredAt: instant(),
  },
  (t) => [
    unique().on(t.domain, t.sourceId),
    index().on(t.confirmedAt),
    index('funding_rounds_open')
      .on(t.confirmedAt)
      .where(sql`${t.deliveredAt} is null`),
  ],
);

export const fundingStories = pgTable(
  'funding_stories',
  {
    id: id(),
    domain: text()
      .notNull()
      .references(() => fundingCompanies.domain, { onDelete: 'cascade' }),
    title: text().notNull(),
    link: text().notNull(),
    firstPublishedAt: instant().notNull(),
    lastPublishedAt: instant().notNull(),
    amounts: dollars()
      .array()
      .notNull()
      .default(sql`'{}'::bigint[]`),
    timesAsked: integer().notNull().default(0),
    attempts: integer().notNull().default(0),
    nextAskAt: instant(),
    roundId: uuid().references(() => fundingRounds.id, { onDelete: 'set null' }),
    claimId: uuid(),
    claimedUntil: instant(),
  },
  (t) => [
    index().on(t.domain),
    index().on(t.nextAskAt),
    index().on(t.lastPublishedAt),
    index().on(t.roundId),
    check('funding_stories_claim', sql`(${t.claimId} is null) = (${t.claimedUntil} is null)`),
  ],
);
