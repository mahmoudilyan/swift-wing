import type { SignalAction, SignalFacts, SignalSettings } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { workflows } from './automation.ts';
import { id, instant, now } from './columns.ts';
import { sheetRows, sheets } from './sheet.ts';
import { sites } from './site.ts';
import { signalHoldReason, signalKind, signalSource } from './tracked-signal-kinds.ts';
import { workspaces } from './workspace.ts';

export const trackedSignals = pgTable(
  'tracked_signals',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    kind: signalKind().notNull(),
    settings: jsonb().$type<SignalSettings>().notNull(),
    siteId: uuid(),
    sheetId: uuid().notNull(),
    restDays: integer().notNull().default(7),
    mostPerDay: integer().notNull().default(50),
    leaveOutSheetIds: uuid()
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    actions: jsonb().$type<SignalAction[]>().notNull().default([]),
    workflowId: uuid(),
    detachedAt: instant(),
    enabledSince: instant(),
    disabledAt: instant(),
    createdBy: text().notNull(),
    createdAt: now(),
    updatedAt: now(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.workspaceId, t.id),
    unique().on(t.workspaceId, t.workflowId),
    foreignKey({
      columns: [t.workspaceId, t.siteId],
      foreignColumns: [sites.workspaceId, sites.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.sheetId],
      foreignColumns: [sheets.workspaceId, sheets.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.workflowId],
      foreignColumns: [workflows.workspaceId, workflows.id],
    }).onDelete('set null'),
    index().on(t.workspaceId, t.createdAt),
    index().on(t.workspaceId, t.sheetId),
    index().on(t.workspaceId, t.siteId),
    index('tracked_signals_of_site')
      .on(t.siteId, t.kind)
      .where(sql`${t.enabledSince} is not null and ${t.deletedAt} is null`),
    index('tracked_signals_of_list')
      .on(t.sheetId)
      .where(
        sql`${t.kind} = 'technology_changed' and ${t.enabledSince} is not null and ${t.deletedAt} is null`,
      ),
    check('tracked_signals_name', sql`char_length(${t.name}) between 1 and 200`),
    check(
      'tracked_signals_settings',
      sql`(${t.kind} = 'technology_changed') = (${t.siteId} is null) and ${t.settings} ->> 'kind' is not distinct from ${t.kind}::text`,
    ),
    check(
      'tracked_signals_limits',
      sql`${t.restDays} between 0 and 90 and ${t.mostPerDay} between 1 and 1000`,
    ),
    check('tracked_signals_deleted', sql`${t.deletedAt} is null or ${t.enabledSince} is null`),
  ],
);

export const signalHits = pgTable(
  'signal_hits',
  {
    id: id(),
    workspaceId: uuid().notNull(),
    signalId: uuid().notNull(),
    dedupeKey: text().notNull(),
    happenedAt: instant().notNull(),
    countedUntil: instant(),
    companyName: text().notNull().default(''),
    companyDomain: text().notNull(),
    personName: text(),
    personEmail: text(),
    facts: jsonb().$type<SignalFacts>().notNull(),
    source: signalSource().notNull(),
    holdReason: signalHoldReason(),
    sheetId: uuid(),
    rowId: uuid(),
    eventId: uuid().unique(),
    wrongAt: instant(),
    wrongBy: text(),
    createdAt: now(),
  },
  (t) => [
    unique().on(t.signalId, t.dedupeKey),
    foreignKey({
      columns: [t.workspaceId, t.signalId],
      foreignColumns: [trackedSignals.workspaceId, trackedSignals.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.sheetId],
      foreignColumns: [sheets.workspaceId, sheets.id],
    }).onDelete('set null'),
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }).onDelete('set null'),
    index().on(t.workspaceId, t.happenedAt, t.id),
    index().on(t.workspaceId, t.signalId),
    index().on(t.workspaceId, t.sheetId),
    index().on(t.sheetId, t.rowId),
    index().on(t.signalId, t.companyDomain, t.happenedAt),
    index().on(t.signalId, t.happenedAt),
    index().on(t.createdAt),
    check('signal_hits_company', sql`${t.companyDomain} <> ''`),
    check('signal_hits_held', sql`${t.holdReason} is null or ${t.eventId} is null`),
    check('signal_hits_wrong', sql`(${t.wrongAt} is null) = (${t.wrongBy} is null)`),
  ],
);

export const signalViews = pgTable(
  'signal_views',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: text().notNull(),
    seenAt: instant().notNull(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
);
