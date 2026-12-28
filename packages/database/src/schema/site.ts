import { siteConsents } from '@swift-wing/shared';
import type { InstallCheck } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, now } from './columns.ts';
import { signalSource } from './tracked-signal-kinds.ts';
import { workspaces } from './workspace.ts';

export const siteConsent = pgEnum('site_consent', siteConsents);
export const siteEventKind = pgEnum('site_event_kind', ['page', 'form', 'identify']);
export const collectCounterKind = pgEnum('collect_counter_kind', [
  'site',
  'visitor',
  'month',
  'other_host',
]);

export const sites = pgTable(
  'sites',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    domain: text().notNull(),
    publicKey: text().notNull().unique(),
    consent: siteConsent().notNull().default('always'),
    readsForms: boolean().notNull().default(false),
    quietPaths: text().array().notNull().default([]),
    officeAddresses: text().array().notNull().default([]),
    installCheck: jsonb().$type<InstallCheck>(),
    createdBy: text().notNull(),
    createdAt: now(),
    firstVisitAt: instant(),
    lastVisitAt: instant(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.workspaceId, t.id),
    uniqueIndex('sites_one_per_domain')
      .on(t.workspaceId, t.domain)
      .where(sql`${t.deletedAt} is null`),
    index('sites_deleted')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
    check('sites_domain', sql`char_length(${t.domain}) between 1 and 253`),
    check('sites_public_key', sql`${t.publicKey} ~ '^sw_[a-z0-9]{24}$'`),
  ],
);

export const siteVisitors = pgTable(
  'site_visitors',
  {
    siteId: uuid().notNull(),
    visitorId: uuid().notNull(),
    workspaceId: uuid().notNull(),
    companyDomain: text(),
    email: text(),
    personName: text(),
    companyName: text(),
    identifiedBy: signalSource(),
    identifiedAt: instant(),
    firstSeenAt: now(),
    lastSeenAt: now(),
    pendingSince: instant(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.visitorId] }),
    foreignKey({
      columns: [t.workspaceId, t.siteId],
      foreignColumns: [sites.workspaceId, sites.id],
    }).onDelete('cascade'),
    index('site_visitors_pending')
      .on(t.pendingSince)
      .where(sql`${t.pendingSince} is not null`),
    index('site_visitors_of_company')
      .on(t.siteId, t.companyDomain)
      .where(sql`${t.companyDomain} is not null`),
    index().on(t.workspaceId, t.lastSeenAt),
    index().on(t.lastSeenAt),
    check(
      'site_visitors_identified',
      sql`(${t.identifiedAt} is null) = (${t.identifiedBy} is null) and (${t.companyDomain} is null or ${t.identifiedAt} is not null)`,
    ),
  ],
);

export const siteEvents = pgTable(
  'site_events',
  {
    siteId: uuid().notNull(),
    id: uuid().notNull(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    visitorId: uuid().notNull(),
    kind: siteEventKind().notNull(),
    path: text(),
    pageKey: text(),
    title: text(),
    referrer: text(),
    seconds: integer(),
    startsVisit: boolean().notNull().default(false),
    email: text(),
    personName: text(),
    companyName: text(),
    companyDomain: text(),
    occurredAt: instant().notNull(),
    receivedAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.id] }),
    foreignKey({
      columns: [t.siteId, t.visitorId],
      foreignColumns: [siteVisitors.siteId, siteVisitors.visitorId],
    }).onDelete('cascade'),
    index().on(t.siteId, t.visitorId, t.occurredAt),
    index('site_events_of_company')
      .on(t.siteId, t.companyDomain, t.occurredAt)
      .where(sql`${t.companyDomain} is not null`),
    index('site_events_visits')
      .on(t.siteId, t.occurredAt, t.companyDomain)
      .where(sql`${t.startsVisit}`),
    index().on(t.workspaceId),
    index().on(t.receivedAt),
    check(
      'site_events_values',
      sql`(${t.kind} = 'identify') = (${t.path} is null) and (${t.path} is null) = (${t.pageKey} is null) and (${t.kind} = 'page') = (${t.email} is null)`,
    ),
    check(
      'site_events_pages',
      sql`${t.kind} = 'page' or (${t.seconds} is null and not ${t.startsVisit})`,
    ),
  ],
);

export const collectCounters = pgTable(
  'collect_counters',
  {
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    kind: collectCounterKind().notNull(),
    subject: text().notNull().default(''),
    windowStart: instant().notNull(),
    count: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.kind, t.subject, t.windowStart] }),
    index().on(t.windowStart),
    check('collect_counters_count', sql`${t.count} >= 0`),
  ],
);

export const siteOtherHosts = pgTable(
  'site_other_hosts',
  {
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    host: text().notNull(),
    count: integer().notNull().default(1),
    lastSeenAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.host] }),
    index().on(t.lastSeenAt),
    check('site_other_hosts_host', sql`char_length(${t.host}) between 1 and 253`),
  ],
);
