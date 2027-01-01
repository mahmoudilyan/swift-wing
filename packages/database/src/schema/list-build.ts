import type { SourceCompany } from '@swift-wing/enrichment';
import type {
  CompanyQuery,
  FoundPerson,
  FoundTool,
  RuleGroup,
  SearchAdvice,
  TechnologySlug,
} from '@swift-wing/shared';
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
    companyCount: integer(),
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

export const toolSearches = pgTable('tool_searches', {
  text: text().primaryKey(),
  status: searchStatus().notNull().default('counting'),
  tools: jsonb().$type<FoundTool[]>().notNull().default([]),
  attempt: integer().notNull().default(1),
  askedAt: now(),
});

export const toolCompanyCounts = pgTable(
  'tool_company_counts',
  {
    questionHash: text().primaryKey(),
    workspaceId: uuid().references(() => workspaces.id, { onDelete: 'set null' }),
    total: integer().notNull(),
    domains: text().array().notNull(),
    costMicros: micros().notNull(),
    askedAt: now(),
  },
  (t) => [index().on(t.workspaceId, t.askedAt)],
);

export type PendingCompany = {
  company: SourceCompany;
  searched: TechnologySlug[];
  network: string | null;
  refusals: number;
};

export type CompanySource = {
  page: number;
  pageSize: number;
  cursor: string | null;
  isDone: boolean;
};

export const buildStatus = pgEnum('build_status', ['running', 'finished', 'failed', 'cancelled']);

export const buildKind = pgEnum('build_kind', ['people', 'companies']);

export const listBuilds = pgTable(
  'list_builds',
  {
    id: id(),
    requestId: uuid().notNull().unique(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    kind: buildKind().notNull().default('people'),
    rules: jsonb().$type<RuleGroup>(),
    query: jsonb().$type<CompanyQuery>(),
    sources: jsonb().$type<CompanySource[]>().notNull().default([]),
    leaveOutKnown: boolean().notNull(),
    leaveOutDoNotContact: boolean().notNull(),
    requestedCount: integer().notNull(),
    addedCount: integer().notNull().default(0),
    checkedCount: integer().notNull().default(0),
    goneCount: integer().notNull().default(0),
    outsideCount: integer().notNull().default(0),
    knownCount: integer().notNull().default(0),
    unfitCount: integer().notNull().default(0),
    unconfirmedCount: integer().notNull().default(0),
    changedCount: integer().notNull().default(0),
    uncheckedCount: integer().notNull().default(0),
    pending: jsonb().$type<PendingCompany[]>().notNull().default([]),
    waitingFor: text(),
    waitingUntil: instant(),
    refusedSince: instant(),
    priceMicros: micros().notNull(),
    companyLimit: integer(),
    companyPriceMicros: micros().notNull().default(0),
    companyCount: integer().notNull().default(0),
    companyPages: jsonb().$type<string[][]>().notNull().default([]),
    hasAllCompanies: boolean().notNull().default(false),
    usageMonth: date().notNull(),
    reservedMicros: micros().notNull(),
    spentMicros: micros().notNull().default(0),
    costMicros: micros().notNull().default(0),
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
      sql`${t.requestedCount} between 1 and case ${t.kind} when 'people' then 10000 else 50000 end and ${t.addedCount} between 0 and ${t.requestedCount}`,
    ),
    check(
      'list_builds_source',
      sql`case ${t.kind} when 'people' then ${t.rules} is not null and ${t.query} is null and ${t.sources} = '[]'::jsonb else ${t.query} is not null and ${t.rules} is null and ${t.sources} <> '[]'::jsonb end`,
    ),
    check(
      'list_builds_left_out',
      sql`least(${t.checkedCount}, ${t.goneCount}, ${t.outsideCount}, ${t.knownCount}, ${t.unfitCount}, ${t.changedCount}, ${t.uncheckedCount}) >= 0 and ${t.unconfirmedCount} between 0 and ${t.addedCount}`,
    ),
    check(
      'list_builds_money',
      sql`${t.spentMicros} = ${t.addedCount} * ${t.priceMicros} + ${t.companyCount} * ${t.companyPriceMicros} and ${t.reservedMicros} >= 0 and ${t.costMicros} >= 0`,
    ),
    check(
      'list_builds_companies',
      sql`${t.companyCount} between 0 and coalesce(${t.companyLimit}, 0) and (${t.companyLimit} is null or (${t.kind} = 'people' and ${t.companyLimit} between 1 and 1000))`,
    ),
    check('list_builds_month', sql`extract(day from ${t.usageMonth}) = 1`),
    check('list_builds_closed', sql`${t.status} = 'running' or ${t.reservedMicros} = 0`),
    check(
      'list_builds_waiting',
      sql`(${t.waitingFor} is null) = (${t.waitingUntil} is null) and (${t.status} = 'running' or (${t.waitingFor} is null and ${t.pending} = '[]'::jsonb))`,
    ),
  ],
);
