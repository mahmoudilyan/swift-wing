import { sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, uuid } from 'drizzle-orm/pg-core';
import { id, instant } from './columns.ts';
import { verification } from './run.ts';
import { outputKind } from './waterfall.ts';
import { workspaces } from './workspace.ts';

export const eventKind = pgEnum('event_kind', [
  'lead_joined_list',
  'lead_left_list',
  'value_found',
  'lookup_found_nothing',
  'run_finished',
  'run_paused',
  'workflow_failed',
  'signal_happened',
]);
export const events = pgTable(
  'events',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    kind: eventKind().notNull(),
    sheetId: uuid(),
    rowIds: uuid()
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    output: outputKind(),
    verification: verification(),
    runId: uuid(),
    workflowId: uuid(),
    stepId: uuid(),
    signalId: uuid(),
    depth: integer().notNull().default(0),
    occurredAt: instant()
      .notNull()
      .default(sql`clock_timestamp()`),
    attempts: integer().notNull().default(0),
    retryAt: instant(),
    deliveredAt: instant(),
    failedAt: instant(),
  },
  (t) => [
    index().on(t.occurredAt),
    index('events_open')
      .on(t.id)
      .where(sql`${t.deliveredAt} is null and ${t.failedAt} is null`),
    index('events_caused')
      .on(t.workspaceId, t.occurredAt)
      .where(sql`${t.depth} > 0`),
    check('events_rows', sql`cardinality(${t.rowIds}) <= 500`),
    check('events_depth', sql`${t.depth} >= 0`),
    check(
      'events_signal',
      sql`(${t.signalId} is not null) = (${t.kind}::text = 'signal_happened')`,
    ),
  ],
);
