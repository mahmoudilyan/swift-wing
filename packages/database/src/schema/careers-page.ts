import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, instant, now } from './columns.ts';

export const careersPages = pgTable(
  'careers_pages',
  {
    domain: text().primaryKey(),
    isKnownToSource: boolean(),
    askedSourceAt: instant(),
    url: text(),
    lookedAt: instant(),
    succeededAt: instant(),
    nextCheckAt: now(),
    claimId: uuid(),
    claimedUntil: instant(),
  },
  (t) => [
    index().on(t.nextCheckAt),
    check('careers_pages_domain', sql`char_length(${t.domain}) between 1 and 253`),
    check(
      'careers_pages_source',
      sql`(${t.isKnownToSource} is null) = (${t.askedSourceAt} is null)`,
    ),
    check('careers_pages_claim', sql`(${t.claimId} is null) = (${t.claimedUntil} is null)`),
  ],
);

export const careersPosts = pgTable(
  'careers_posts',
  {
    id: id(),
    domain: text()
      .notNull()
      .references(() => careersPages.domain, { onDelete: 'cascade' }),
    titleKey: text().notNull(),
    title: text().notNull(),
    link: text().notNull(),
    notSeenAt: instant(),
    firstSeenAt: instant().notNull(),
    lastSeenAt: instant().notNull(),
    deliveredAt: instant(),
  },
  (t) => [
    unique().on(t.domain, t.titleKey),
    index().on(t.lastSeenAt),
    index('careers_posts_open')
      .on(t.firstSeenAt)
      .where(sql`${t.deliveredAt} is null and ${t.notSeenAt} is not null`),
  ],
);
