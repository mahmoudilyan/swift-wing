import { leadKeyKinds } from '@swift-wing/shared';
import type { DetailOrigins } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, now } from './columns.ts';
import { verification } from './run.ts';
import { sheetRows, sheets } from './sheet.ts';
import { workspaces } from './workspace.ts';

export const people = pgTable(
  'people',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    createdAt: now(),
  },
  (t) => [unique().on(t.workspaceId, t.id)],
);

export const personKeyKind = pgEnum('person_key_kind', leadKeyKinds);

export const personKeys = pgTable(
  'person_keys',
  {
    workspaceId: uuid().notNull(),
    kind: personKeyKind().notNull(),
    key: text().notNull(),
    personId: uuid().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.personId],
      foreignColumns: [people.workspaceId, people.id],
    }).onDelete('cascade'),
    primaryKey({ columns: [t.workspaceId, t.kind, t.key] }),
    index().on(t.personId),
  ],
);

export const doNotContact = pgTable(
  'do_not_contact',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    entryId: uuid().notNull(),
    kind: personKeyKind().notNull(),
    key: text().notNull(),
    toldApartBy: personKeyKind().array().notNull().default([]),
    createdAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.kind, t.key] }),
    index().on(t.workspaceId, t.entryId),
  ],
);

export const doNotContactPhones = pgTable(
  'do_not_contact_phones',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    entryId: uuid().notNull(),
    phone: text().notNull(),
    createdAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.phone, t.entryId] }),
    index().on(t.workspaceId, t.entryId),
  ],
);

export const foundContactKind = pgEnum('found_contact_kind', ['email', 'phone', 'name']);

export const foundContacts = pgTable(
  'found_contacts',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    kind: foundContactKind().notNull(),
    valueHash: text().notNull(),
    source: text().notNull(),
    foundAt: instant().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.kind, t.valueHash] })],
);

export const leads = pgTable(
  'leads',
  {
    rowId: uuid().primaryKey(),
    sheetId: uuid().notNull(),
    workspaceId: uuid().notNull(),
    personId: uuid().notNull(),
    name: text(),
    company: text(),
    jobTitle: text(),
    companyDomain: text(),
    country: text(),
    industry: text(),
    companySize: integer(),
    linkedinUrl: text(),
    workEmail: text(),
    phone: text(),
    agreedToAdsOn: date(),
    adsAgreement: text(),
    origins: jsonb().$type<DetailOrigins>().notNull().default({}),
    isEmailVerified: boolean().notNull().default(false),
    indexedAt: now(),
  },
  (t) => [
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.sheetId],
      foreignColumns: [sheets.workspaceId, sheets.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.personId],
      foreignColumns: [people.workspaceId, people.id],
    }),
    index().on(t.workspaceId, t.personId),
    index().on(t.sheetId),
    index('leads_of_company')
      .on(t.sheetId, t.companyDomain)
      .where(sql`${t.companyDomain} is not null`),
    index().on(t.personId),
  ],
);

export const emailChecks = pgTable(
  'email_checks',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    email: text().notNull(),
    verification: verification().notNull(),
    checkedAt: now(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.email] })],
);

export const leadChanges = pgTable('lead_changes', {
  id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  sheetId: uuid().notNull(),
  rowId: uuid(),
  changedAt: now(),
});

export const sheetStats = pgTable('sheet_stats', {
  sheetId: uuid()
    .primaryKey()
    .references(() => sheets.id, { onDelete: 'cascade' }),
  leadCount: integer().notNull(),
  emailCount: integer(),
  changedAt: instant().notNull(),
  syncedAt: instant(),
});

export const liveListLeads = pgTable(
  'live_list_leads',
  {
    sheetId: uuid().notNull(),
    personId: uuid()
      .notNull()
      .references(() => people.id),
    rowId: uuid().notNull().unique(),
    sourceRowId: uuid().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }).onDelete('cascade'),
    index().on(t.personId),
    primaryKey({ columns: [t.sheetId, t.personId] }),
  ],
);
