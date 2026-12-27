import type { FoundPerson, RuleGroup, SearchAdvice } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, micros, now } from './columns.ts';
import { sheets } from './sheet.ts';
import { workspaces } from './workspace.ts';

export const searchStatus = pgEnum('search_status', ['counting', 'done', 'failed']);

export const peopleSearches = pgTable(
  'people_searches',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    queryHash: text().notNull(),
    rules: jsonb().$type<RuleGroup>().notNull(),
    status: searchStatus().notNull().default('counting'),
    matchCount: integer(),
    isExact: boolean(),
    sample: jsonb().$type<FoundPerson[]>(),
    advice: jsonb().$type<SearchAdvice>(),
    createdAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    index().on(t.workspaceId, t.queryHash, t.createdAt),
    check(
      'people_searches_done',
      sql`${t.status} <> 'done' or (${t.matchCount} is not null and ${t.sample} is not null)`,
    ),
  ],
);

export const buildStatus = pgEnum('build_status', ['running', 'finished', 'failed', 'cancelled']);

export const listBuilds = pgTable(
  'list_builds',
  {
    id: id(),
    requestId: uuid().notNull().unique(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    rules: jsonb().$type<RuleGroup>().notNull(),
    leaveOutKnown: boolean().notNull(),
    leaveOutDoNotContact: boolean().notNull(),
    requestedCount: integer().notNull(),
    addedCount: integer().notNull().default(0),
    priceMicros: micros().notNull(),
    usageMonth: date().notNull(),
    reservedMicros: micros().notNull(),
    spentMicros: micros().notNull().default(0),
    status: buildStatus().notNull().default('running'),
    branch: integer().notNull().default(0),
    page: integer().notNull().default(1),
    pagesRead: integer().notNull().default(0),
    createdAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    uniqueIndex('list_builds_one_running')
      .on(t.sheetId)
      .where(sql`${t.status} = 'running'`),
    index('list_builds_running')
      .on(t.status)
      .where(sql`${t.status} = 'running'`),
    index().on(t.sheetId),
    check(
      'list_builds_count',
      sql`${t.requestedCount} between 1 and 10000 and ${t.addedCount} between 0 and ${t.requestedCount}`,
    ),
    check(
      'list_builds_money',
      sql`${t.spentMicros} = ${t.addedCount} * ${t.priceMicros} and ${t.reservedMicros} >= 0`,
    ),
    check('list_builds_month', sql`extract(day from ${t.usageMonth}) = 1`),
    check('list_builds_closed', sql`${t.status} = 'running' or ${t.reservedMicros} = 0`),
  ],
);
