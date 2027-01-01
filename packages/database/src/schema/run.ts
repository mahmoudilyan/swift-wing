import type { CompanyFacts } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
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
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, instant, micros, now } from './columns.ts';
import { sheetColumns, sheetRows, sheets } from './sheet.ts';
import { waterfallVersions } from './waterfall.ts';

export const runKind = pgEnum('run_kind', ['full', 'test']);
export const runStatus = pgEnum('run_status', [
  'starting',
  'running',
  'paused',
  'stopping',
  'stopped',
  'ending',
  'ended',
  'finished',
]);
export const pauseReason = pgEnum('pause_reason', [
  'spending_limit',
  'workspace_allowance',
  'provider_price',
  'provider_unavailable',
  'service_unavailable',
]);
export const cellStatus = pgEnum('cell_status', [
  'queued',
  'running',
  'found',
  'not_found',
  'error',
  'skipped',
]);
export const lookupStatus = pgEnum('lookup_status', [
  'waiting',
  'in_progress',
  'found',
  'not_found',
  'failed',
  'unknown',
]);
export const costSource = pgEnum('cost_source', ['treg', 'assumed']);
export const verification = pgEnum('verification', ['verified', 'unverified', 'no_status']);
export const attemptOutcome = pgEnum('attempt_outcome', [
  'accepted',
  'rejected',
  'not_found',
  'failed',
  'opted_out',
  'missing_input',
  'over_row_limit',
]);

export const runs = pgTable(
  'runs',
  {
    id: id(),
    sheetId: uuid()
      .notNull()
      .references(() => sheets.id, { onDelete: 'cascade' }),
    versionId: uuid().notNull(),
    columnId: uuid(),
    columnName: text().notNull(),
    kind: runKind().notNull(),
    status: runStatus().notNull().default('starting'),
    revision: integer().notNull().default(0),
    pauseReason: pauseReason(),
    blockedEndpointId: text(),
    blockedPriceMicros: micros(),
    skippedEndpointIds: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    spendingLimitMicros: micros(),
    reservedMicros: micros().notNull().default(0),
    spentMicros: micros().notNull().default(0),
    createdAt: now(),
    finishedAt: instant(),
    retriedAt: instant(),
    retryAt: instant(),
    retryCount: integer().notNull().default(0),
  },
  (t) => [
    unique().on(t.sheetId, t.id),
    foreignKey({
      columns: [t.sheetId, t.versionId],
      foreignColumns: [waterfallVersions.sheetId, waterfallVersions.id],
    }),
    foreignKey({
      columns: [t.sheetId, t.columnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    index().on(t.sheetId, t.createdAt),
    index().on(t.versionId),
    index('runs_active')
      .on(t.status)
      .where(sql`${t.status} in ('starting', 'running', 'stopping', 'ending')`),
    check('runs_money', sql`${t.reservedMicros} >= 0 and ${t.spentMicros} >= 0`),
    check('runs_retries', sql`${t.retryCount} >= 0`),
    check('runs_pause', sql`(${t.status} = 'paused') = (${t.pauseReason} is not null)`),
  ],
);

export const runPrices = pgTable(
  'run_prices',
  {
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    endpointId: text().notNull(),
    priceMicros: micros().notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.endpointId] })],
);

export const runCells = pgTable(
  'run_cells',
  {
    sheetId: uuid().notNull(),
    runId: uuid().notNull(),
    rowId: uuid().notNull(),
    heldColumnId: uuid(),
    ordinal: integer().notNull(),
    pass: integer().notNull().default(1),
    status: cellStatus().notNull().default('queued'),
    inputs: jsonb().$type<Record<string, string>>(),
    neededMicros: micros(),
    editedAt: instant(),
    changedAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.rowId] }),
    foreignKey({ columns: [t.sheetId, t.runId], foreignColumns: [runs.sheetId, runs.id] }).onDelete(
      'cascade',
    ),
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }),
    foreignKey({
      columns: [t.sheetId, t.heldColumnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    uniqueIndex('run_cells_one_unfinished_run')
      .on(t.rowId, t.heldColumnId)
      .where(sql`${t.heldColumnId} is not null`),
    index().on(t.rowId),
    index().on(t.runId, t.status, t.ordinal),
    index().on(t.runId, t.changedAt),
  ],
);

export const lookups = pgTable(
  'lookups',
  {
    id: id(),
    runId: uuid()
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    endpointId: text().notNull(),
    inputHash: text().notNull(),
    pass: integer().notNull(),
    status: lookupStatus().notNull(),
    ownerRowId: uuid().notNull(),
    usageMonth: date().notNull(),
    tokenFingerprint: text().notNull(),
    sendCount: integer().notNull().default(0),
    unansweredSends: integer().notNull().default(0),
    sentAt: instant(),
    rateLimitedUntil: instant(),
    reservedMicros: micros().notNull(),
    costMicros: micros(),
    costSource: costSource(),
    servedVia: text(),
    tregCallId: text(),
    value: text(),
    verification: verification(),
    facts: jsonb().$type<CompanyFacts>(),
    failureReason: text(),
    createdAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    unique().on(t.runId, t.id),
    unique().on(t.runId, t.endpointId, t.inputHash, t.pass),
    index().on(t.ownerRowId),
    index('lookups_open')
      .on(t.runId)
      .where(sql`${t.status} in ('waiting', 'in_progress')`),
    check(
      'lookups_reserved',
      sql`${t.reservedMicros} >= 0 and (${t.status} = 'in_progress' or ${t.reservedMicros} = 0)`,
    ),
    check('lookups_unanswered', sql`${t.unansweredSends} >= 0`),
    check('lookups_cost', sql`${t.costMicros} >= 0`),
    check(
      'lookups_settled',
      sql`(${t.status} in ('waiting', 'in_progress')) = (${t.costMicros} is null)`,
    ),
    check('lookups_cost_source', sql`(${t.costMicros} is null) = (${t.costSource} is null)`),
  ],
);

export const attempts = pgTable(
  'attempts',
  {
    runId: uuid().notNull(),
    rowId: uuid().notNull(),
    pass: integer().notNull(),
    position: integer().notNull(),
    lookupId: uuid(),
    reused: boolean().notNull().default(false),
    outcome: attemptOutcome(),
    reason: text(),
    createdAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.rowId, t.pass, t.position] }),
    foreignKey({
      columns: [t.runId, t.rowId],
      foreignColumns: [runCells.runId, runCells.rowId],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.runId, t.lookupId],
      foreignColumns: [lookups.runId, lookups.id],
    }).onDelete('cascade'),
    index().on(t.lookupId),
    check(
      'attempts_lookup',
      sql`coalesce(${t.outcome} = 'opted_out', false) or coalesce(${t.outcome} in ('missing_input', 'over_row_limit'), false) = (${t.lookupId} is null)`,
    ),
  ],
);

export const enrichedCells = pgTable(
  'enriched_cells',
  {
    sheetId: uuid().notNull(),
    rowId: uuid().notNull(),
    columnId: uuid().notNull(),
    status: cellStatus(),
    runId: uuid(),
    valueRunId: uuid(),
    valueEndpointId: text(),
    editedAt: instant(),
    updatedAt: now(),
  },
  (t) => [
    primaryKey({ columns: [t.rowId, t.columnId] }),
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.sheetId, t.columnId],
      foreignColumns: [sheetColumns.sheetId, sheetColumns.id],
    }),
    foreignKey({ columns: [t.sheetId, t.runId], foreignColumns: [runs.sheetId, runs.id] }),
    foreignKey({ columns: [t.sheetId, t.valueRunId], foreignColumns: [runs.sheetId, runs.id] }),
    index().on(t.columnId, t.status),
    index().on(t.runId),
    index().on(t.valueRunId),
    check(
      'enriched_cells_final',
      sql`${t.status} is null or ${t.status} not in ('queued', 'running')`,
    ),
    check('enriched_cells_reason', sql`${t.status} is not null or ${t.editedAt} is not null`),
  ],
);
