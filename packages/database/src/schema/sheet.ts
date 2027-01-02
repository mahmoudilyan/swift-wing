import type { RuleGroup } from '@swift-wing/shared';
import { columnFields, listSources } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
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
import { workspaces } from './workspace.ts';

export const columnKind = pgEnum('column_kind', ['text', 'waterfall']);
export const leadField = pgEnum('lead_field', columnFields);
export const listSource = pgEnum('list_source', listSources);

export const sheets = pgTable(
  'sheets',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    name: text().notNull(),
    nextColumnKey: integer().notNull().default(1),
    source: listSource().notNull().default('csv'),
    isLive: boolean().notNull().default(false),
    rules: jsonb().$type<RuleGroup>(),
    createdAt: now(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.workspaceId, t.id),
    index().on(t.workspaceId, t.createdAt),
    check(
      'sheets_live',
      sql`not ${t.isLive} or (${t.source} = 'leads' and ${t.rules} is not null)`,
    ),
  ],
);

export const sheetColumns = pgTable(
  'sheet_columns',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    key: integer().notNull(),
    kind: columnKind().notNull(),
    field: leadField(),
    name: text().notNull(),
    position: integer().notNull(),
    width: integer().notNull().default(180),
    hidden: boolean().notNull().default(false),
    createdAt: now(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.sheetId, t.key),
    unique().on(t.sheetId, t.id),
    uniqueIndex('sheet_columns_one_per_field')
      .on(t.sheetId, t.field)
      .where(sql`${t.field} is not null and ${t.deletedAt} is null`),
  ],
);

export const sheetRows = pgTable(
  'sheet_rows',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    leadId: uuid()
      .notNull()
      .default(sql`uuidv7()`),
    position: bigint({ mode: 'number' }).notNull(),
    values: jsonb().$type<Record<string, string>>().notNull().default({}),
    origins: jsonb().$type<Record<string, string>>().notNull().default({}),
    deletedAgreementOn: date(),
    phoneTypedAt: instant(),
    createdAt: now(),
    updatedAt: now(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.sheetId, t.id),
    uniqueIndex('sheet_rows_one_per_lead')
      .on(t.sheetId, t.leadId)
      .where(sql`${t.deletedAt} is null`),
    index('sheet_rows_live')
      .on(t.sheetId, t.position, t.id)
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const imports = pgTable(
  'imports',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    requestId: uuid().notNull().unique(),
    fileName: text().notNull(),
    columns: jsonb().$type<string[]>().notNull(),
    importedCount: integer().notNull(),
    rejectedCount: integer().notNull(),
    datedCount: integer().notNull().default(0),
    unreadDateCount: integer().notNull().default(0),
    unansweredCount: integer().notNull().default(0),
    refusedCount: integer().notNull().default(0),
    keptDateCount: integer().notNull().default(0),
    takenDateCount: integer().notNull().default(0),
    updatedCount: integer().notNull().default(0),
    createdAt: now(),
  },
  (t) => [index().on(t.sheetId)],
);

export const importRejections = pgTable(
  'import_rejections',
  {
    importId: uuid()
      .notNull()
      .references(() => imports.id, { onDelete: 'cascade' }),
    lineNumber: integer().notNull(),
    summary: text().notNull(),
    values: jsonb().$type<string[]>(),
    reason: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.importId, t.lineNumber] })],
);
