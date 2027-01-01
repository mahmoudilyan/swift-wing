import { sql } from 'drizzle-orm';
import { check, date, index, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { id, instant, micros, now } from './columns.ts';

export const workspaces = pgTable(
  'workspaces',
  {
    id: id(),
    clerkOrganizationId: text().unique(),
    name: text().notNull(),
    monthlyAllowanceMicros: micros(),
    defaultRunLimitMicros: micros().notNull().default(500_000),
    defaultLeadLimitMicros: micros().default(100_000),
    createdAt: now(),
    deletedAt: instant(),
    purgeStartedAt: instant(),
  },
  (t) => [
    index('workspaces_deleted')
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
    check('workspaces_allowance', sql`${t.monthlyAllowanceMicros} >= 0`),
    check('workspaces_run_limit', sql`${t.defaultRunLimitMicros} between 1000 and 1000000000`),
    check('workspaces_lead_limit', sql`${t.defaultLeadLimitMicros} between 1000 and 10000000`),
  ],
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

export const companyCountries = pgTable(
  'company_countries',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    countries: text().array().notNull(),
    givenBy: text().notNull(),
    givenByName: text().notNull(),
    givenAt: instant().notNull(),
  },
  (t) => [
    index().on(t.workspaceId, t.givenAt),
    check('company_countries_some', sql`cardinality(${t.countries}) > 0`),
  ],
);
