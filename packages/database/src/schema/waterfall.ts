import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, micros, now } from './columns.ts';
import { sheetColumns, sheets } from './sheet.ts';

export const outputKind = pgEnum('output_kind', [
  'work_email',
  'phone_number',
  'company_domain',
  'job_title',
]);
export const conditionOperator = pgEnum('condition_operator', [
  'is_empty',
  'is_not_empty',
  'equals',
  'contains',
]);
export const chargeBasis = pgEnum('charge_basis', ['lookup', 'result']);

export const waterfallVersions = pgTable(
  'waterfall_versions',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    columnId: uuid(),
    number: integer(),
    output: outputKind().notNull(),
    rowLimitMicros: micros(),
    conditionColumnId: uuid(),
    conditionOperator: conditionOperator(),
    conditionOperand: text(),
    createdAt: now(),
  },
  (t) => [
    unique().on(t.sheetId, t.id),
    unique().on(t.columnId, t.number),
    foreignKey({
      columns: [t.sheetId, t.columnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    foreignKey({
      columns: [t.sheetId, t.conditionColumnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    check('waterfall_versions_saved', sql`(${t.columnId} is null) = (${t.number} is null)`),
    check(
      'waterfall_versions_condition',
      sql`(${t.conditionColumnId} is null) = (${t.conditionOperator} is null)`,
    ),
  ],
);

export const waterfallInputs = pgTable(
  'waterfall_inputs',
  {
    sheetId: uuid().notNull(),
    versionId: uuid().notNull(),
    name: text().notNull(),
    columnId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.name] }),
    foreignKey({
      columns: [t.sheetId, t.versionId],
      foreignColumns: [waterfallVersions.sheetId, waterfallVersions.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.sheetId, t.columnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    index().on(t.columnId),
  ],
);

export const waterfallSteps = pgTable(
  'waterfall_steps',
  {
    versionId: uuid()
      .notNull()
      .references(() => waterfallVersions.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    endpointId: text().notNull(),
    enabled: boolean().notNull().default(true),
    requireVerified: boolean().notNull().default(false),
    priceMicros: micros().notNull(),
    chargeBasis: chargeBasis().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.position] }),
    unique().on(t.versionId, t.endpointId),
    check('waterfall_steps_price', sql`${t.priceMicros} >= 0`),
  ],
);
