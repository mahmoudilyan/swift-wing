import { websiteStates } from '@swift-wing/shared';
import type { CompanyQuery, FoundCompany, TechnologySlug, ToolSlug } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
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
import { id, instant, micros, now } from './columns.ts';
import { searchStatus } from './list-build.ts';
import { workspaces } from './workspace.ts';

export const companyPreviews = pgTable(
  'company_previews',
  {
    queryHash: text().primaryKey(),
    query: jsonb().$type<CompanyQuery>().notNull(),
    status: searchStatus().notNull().default('counting'),
    attempt: integer().notNull().default(1),
    matchCount: integer(),
    unknownCountryCount: integer(),
    isExact: boolean(),
    sample: jsonb().$type<FoundCompany[]>(),
    startedAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    index().on(t.startedAt),
    check(
      'company_previews_done',
      sql`${t.status} <> 'done' or (${t.finishedAt} is not null and num_nulls(${t.matchCount}, ${t.unknownCountryCount}, ${t.isExact}, ${t.sample}) = 0)`,
    ),
    check('company_previews_count', sql`${t.matchCount} >= 0 and ${t.unknownCountryCount} >= 0`),
  ],
);

export const companySearches = pgTable(
  'company_searches',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    queryHash: text()
      .notNull()
      .references(() => companyPreviews.queryHash, { onDelete: 'cascade' }),
    isPaid: boolean().notNull(),
    costMicros: micros().notNull().default(0),
    createdAt: now(),
  },
  (t) => [
    index().on(t.workspaceId, t.createdAt),
    index().on(t.queryHash),
    index().on(t.createdAt),
    check(
      'company_searches_cost',
      sql`${t.costMicros} >= 0 and (${t.isPaid} or ${t.costMicros} = 0)`,
    ),
  ],
);

export const websiteState = pgEnum('website_state', websiteStates);
export const technologyChange = pgEnum('technology_change', ['started', 'stopped']);

export const siteChecks = pgTable(
  'site_checks',
  {
    domain: text().primaryKey(),
    state: websiteState(),
    countryHint: text(),
    emails: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    phones: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    whatsapp: text(),
    instagram: text(),
    tiktok: text(),
    snapchat: text(),
    commercialRegistration: text(),
    productCount: integer(),
    reading: integer().notNull().default(1),
    technologies: text().array().$type<TechnologySlug[]>(),
    missingTechnologies: text().array().$type<TechnologySlug[]>(),
    tools: text().array().$type<ToolSlug[]>(),
    round: uuid(),
    checkedAt: instant(),
    firstSucceededAt: instant(),
    succeededAt: instant(),
    nextCheckAt: now(),
    claimedUntil: instant(),
  },
  (t) => [
    index().on(t.nextCheckAt),
    index().on(t.round),
    index().on(t.checkedAt),
    check('site_checks_domain', sql`char_length(${t.domain}) between 1 and 253`),
    check('site_checks_state', sql`(${t.state} is null) = (${t.checkedAt} is null)`),
    check('site_checks_success', sql`(${t.firstSucceededAt} is null) = (${t.succeededAt} is null)`),
  ],
);

export const siteNetworks = pgTable(
  'site_networks',
  {
    network: text().primaryKey(),
    nextVisitAt: instant().notNull(),
    pausedUntil: instant(),
    pauseCount: integer().notNull().default(0),
    goodCount: integer().notNull().default(0),
    refusalCount: integer().notNull().default(0),
  },
  (t) => [
    index().on(t.nextVisitAt),
    check(
      'site_networks_counts',
      sql`${t.pauseCount} >= 0 and ${t.goodCount} >= 0 and ${t.refusalCount} >= 0`,
    ),
  ],
);

export const technologyFacts = pgTable(
  'technology_facts',
  {
    domain: text()
      .notNull()
      .references(() => siteChecks.domain, { onDelete: 'cascade' }),
    technology: text().notNull(),
    isUsed: boolean().notNull(),
    episode: integer().notNull().default(1),
    firstSeenAt: instant().notNull(),
    lastSeenAt: instant().notNull(),
    missingSince: instant(),
  },
  (t) => [
    primaryKey({ columns: [t.domain, t.technology] }),
    check('technology_facts_missing', sql`${t.isUsed} or ${t.missingSince} is not null`),
  ],
);

export const technologyChanges = pgTable(
  'technology_changes',
  {
    id: id(),
    domain: text()
      .notNull()
      .references(() => siteChecks.domain, { onDelete: 'cascade' }),
    technology: text().notNull(),
    change: technologyChange().notNull(),
    episode: integer().notNull(),
    round: uuid().notNull(),
    detectedAt: now(),
    refusedAt: instant(),
    deliveredAt: instant(),
  },
  (t) => [
    unique().on(t.domain, t.technology, t.change, t.episode),
    index().on(t.round, t.technology),
    index().on(t.detectedAt),
    index('technology_changes_open')
      .on(t.detectedAt)
      .where(sql`${t.deliveredAt} is null and ${t.refusedAt} is null`),
  ],
);
