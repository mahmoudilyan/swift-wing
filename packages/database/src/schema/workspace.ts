import { sql } from 'drizzle-orm';
import { check, pgTable, text } from 'drizzle-orm/pg-core';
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
