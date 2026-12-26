import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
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
import { workspaces } from './workspace.ts';

export const columnKind = pgEnum('column_kind', ['text', 'waterfall']);

export const sheets = pgTable(
  'sheets',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id),
    name: text().notNull(),
    nextColumnKey: integer().notNull().default(1),
    createdAt: now(),
    deletedAt: instant(),
  },
  (t) => [index().on(t.workspaceId, t.createdAt)],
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
    name: text().notNull(),
    position: integer().notNull(),
    width: integer().notNull().default(180),
    hidden: boolean().notNull().default(false),
    createdAt: now(),
    deletedAt: instant(),
  },
  (t) => [unique().on(t.sheetId, t.key), unique().on(t.sheetId, t.id)],
);

export const sheetRows = pgTable(
  'sheet_rows',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    position: bigint({ mode: 'number' }).notNull(),
    values: jsonb().$type<Record<string, string>>().notNull().default({}),
    createdAt: now(),
    updatedAt: now(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.sheetId, t.id),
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
    fileName: text().notNull(),
    importedCount: integer().notNull(),
    rejectedCount: integer().notNull(),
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
    reason: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.importId, t.lineNumber] })],
);
