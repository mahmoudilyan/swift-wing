import { siteConsents } from '@swift-wing/shared';
import type { InstallCheck } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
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
import { sheetRows, sheets } from './sheet.ts';
import { signalSource } from './tracked-signal-kinds.ts';
import { workspaces } from './workspace.ts';

export const siteConsent = pgEnum('site_consent', siteConsents);
export const siteEventKind = pgEnum('site_event_kind', ['page', 'form', 'identify']);
export const collectCounterKind = pgEnum('collect_counter_kind', ['site', 'visitor', 'month']);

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
    title: text(),
    referrer: text(),
    email: text(),
    personName: text(),
    companyName: text(),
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
    index().on(t.siteId, t.receivedAt),
    index().on(t.workspaceId),
    index().on(t.receivedAt),
    check(
      'site_events_values',
      sql`(${t.kind} = 'identify' or ${t.path} is not null) and (${t.kind} <> 'form' or ${t.email} is not null)`,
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

export const leadLinks = pgTable(
  'lead_links',
  {
    token: text().primaryKey(),
    workspaceId: uuid().notNull(),
    sheetId: uuid().notNull(),
    rowId: uuid().notNull(),
    createdBy: text().notNull(),
    createdAt: now(),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.sheetId],
      foreignColumns: [sheets.workspaceId, sheets.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }).onDelete('cascade'),
    unique().on(t.sheetId, t.rowId),
    index().on(t.workspaceId, t.sheetId),
    check('lead_links_token', sql`${t.token} ~ '^[A-Za-z0-9_-]{16,64}$'`),
  ],
);
