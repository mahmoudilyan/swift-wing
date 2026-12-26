import { sql } from 'drizzle-orm';
import { check, date, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { id, micros, now } from './columns.ts';

export const workspaces = pgTable(
  'workspaces',
  {
    id: id(),
    clerkOrganizationId: text().unique(),
    name: text().notNull(),
    monthlyAllowanceMicros: micros(),
    createdAt: now(),
  },
  (t) => [check('workspaces_allowance', sql`${t.monthlyAllowanceMicros} >= 0`)],
);

export const workspaceUsage = pgTable(
  'workspace_usage',
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    month: date().notNull(),
    reservedMicros: micros().notNull().default(0),
    spentMicros: micros().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.month] }),
    check('workspace_usage_money', sql`${t.reservedMicros} >= 0 and ${t.spentMicros} >= 0`),
    check('workspace_usage_month', sql`extract(day from ${t.month}) = 1`),
  ],
);
