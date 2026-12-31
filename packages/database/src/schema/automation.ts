import type { LookupOutput, WorkflowDefinition, WorkflowFailureDetail } from '@swift-wing/shared';
import { workflowStartTypes } from '@swift-wing/shared';
import { sql } from 'drizzle-orm';
import {
  check,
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
import { id, instant, now } from './columns.ts';
import { runs } from './run.ts';
import { sheetRows, sheets } from './sheet.ts';
import { outputKind } from './waterfall.ts';
import { workspaces } from './workspace.ts';

export const workflowStartKind = pgEnum('workflow_start_kind', workflowStartTypes);
export const workflowResource = pgEnum('workflow_resource', [
  'list',
  'audience',
  'hubspot',
  'slack',
]);
export const enrollmentStatus = pgEnum('enrollment_status', [
  'queued',
  'active',
  'finished',
  'stopped',
  'cancelled',
]);
export const stepResultStatus = pgEnum('step_result_status', ['open', 'passed', 'failed']);
export const workflowBranch = pgEnum('workflow_branch', ['yes', 'no']);
export const sendStatus = pgEnum('send_status', [
  'sending',
  'sent',
  'not_sent',
  'refused',
  'unknown',
]);
export const digestStatus = pgEnum('digest_status', ['open', 'posting', 'posted', 'failed']);
export const workflowTestStatus = pgEnum('workflow_test_status', ['running', 'finished', 'failed']);

export const workflows = pgTable(
  'workflows',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    currentVersion: integer().notNull().default(1),
    enabledSince: instant(),
    startKind: workflowStartKind().notNull(),
    startSheetId: uuid(),
    startOutput: outputKind().$type<LookupOutput>(),
    startSignalId: uuid(),
    nextStartAt: instant(),
    lastStartAt: instant(),
    createdBy: text().notNull(),
    createdAt: now(),
    updatedAt: now(),
    deletedAt: instant(),
  },
  (t) => [
    unique().on(t.workspaceId, t.id),
    index().on(t.workspaceId, t.createdAt),
    index('workflows_listening')
      .on(t.workspaceId, t.startKind)
      .where(sql`${t.enabledSince} is not null and ${t.deletedAt} is null`),
    index('workflows_due')
      .on(t.nextStartAt)
      .where(sql`${t.nextStartAt} is not null`),
    check(
      'workflows_signal',
      sql`${t.startSignalId} is null or ${t.startKind}::text = 'signal_happens'`,
    ),
    check('workflows_name', sql`char_length(${t.name}) between 1 and 200`),
    check(
      'workflows_schedule',
      sql`(${t.nextStartAt} is not null) = (${t.startKind} = 'schedule' and ${t.enabledSince} is not null and ${t.deletedAt} is null)`,
    ),
  ],
);

export const workflowVersions = pgTable(
  'workflow_versions',
  {
    id: id(),
    workflowId: uuid()
      .notNull()
      .references(() => workflows.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    definition: jsonb().$type<WorkflowDefinition>().notNull(),
    createdBy: text().notNull(),
    createdAt: now(),
  },
  (t) => [unique().on(t.workflowId, t.number), unique().on(t.workflowId, t.id)],
);

export const workflowUses = pgTable(
  'workflow_uses',
  {
    versionId: uuid()
      .notNull()
      .references(() => workflowVersions.id, { onDelete: 'cascade' }),
    resource: workflowResource().notNull(),
    resourceId: text().notNull().default(''),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.resource, t.resourceId] }),
    index().on(t.resource, t.resourceId),
  ],
);

export const workflowBatches = pgTable(
  'workflow_batches',
  {
    id: id(),
    workflowId: uuid().notNull(),
    versionId: uuid().notNull(),
    eventId: uuid(),
    scheduledFor: instant(),
    requestId: uuid(),
    depth: integer().notNull().default(0),
    leadCount: integer().notNull(),
    createdAt: now(),
  },
  (t) => [
    foreignKey({
      columns: [t.workflowId, t.versionId],
      foreignColumns: [workflowVersions.workflowId, workflowVersions.id],
    }).onDelete('cascade'),
    unique().on(t.workflowId, t.eventId),
    unique().on(t.workflowId, t.scheduledFor),
    unique().on(t.workflowId, t.requestId),
    index().on(t.eventId),
    check(
      'workflow_batches_cause',
      sql`num_nonnulls(${t.eventId}, ${t.scheduledFor}, ${t.requestId}) = 1`,
    ),
  ],
);

export const workflowEnrollments = pgTable(
  'workflow_enrollments',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    workflowId: uuid().notNull(),
    versionId: uuid().notNull(),
    batchId: uuid()
      .notNull()
      .references(() => workflowBatches.id, { onDelete: 'cascade' }),
    sheetId: uuid().notNull(),
    rowId: uuid().notNull(),
    status: enrollmentStatus().notNull().default('queued'),
    currentStepId: uuid(),
    wakeAt: instant(),
    createdAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.workflowId],
      foreignColumns: [workflows.workspaceId, workflows.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.sheetId],
      foreignColumns: [sheets.workspaceId, sheets.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workflowId, t.versionId],
      foreignColumns: [workflowVersions.workflowId, workflowVersions.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }).onDelete('cascade'),
    unique().on(t.batchId, t.rowId),
    uniqueIndex('workflow_enrollments_one_on_its_way')
      .on(t.workflowId, t.rowId)
      .where(sql`${t.status} in ('queued', 'active')`),
    index('workflow_enrollments_queued')
      .on(t.workspaceId, t.id)
      .where(sql`${t.status} = 'queued'`),
    index('workflow_enrollments_overdue')
      .on(t.wakeAt)
      .where(sql`${t.status} = 'active'`),
    index().on(t.workflowId, t.createdAt),
    index().on(t.workflowId, t.status),
    index('workflow_enrollments_last_finished')
      .on(t.workflowId, t.finishedAt)
      .where(sql`${t.status} = 'finished'`),
    index().on(t.sheetId, t.rowId),
    check(
      'workflow_enrollments_finished',
      sql`(${t.status} in ('finished', 'stopped', 'cancelled')) = (${t.finishedAt} is not null)`,
    ),
  ],
);

export const workflowDigests = pgTable(
  'workflow_digests',
  {
    id: id(),
    workflowId: uuid().notNull(),
    versionId: uuid().notNull(),
    stepId: uuid().notNull(),
    status: digestStatus().notNull().default('open'),
    lastLeadAt: now(),
    openedAt: now(),
    postedAt: instant(),
  },
  (t) => [
    foreignKey({
      columns: [t.workflowId, t.versionId],
      foreignColumns: [workflowVersions.workflowId, workflowVersions.id],
    }).onDelete('cascade'),
    uniqueIndex('workflow_digests_one_open')
      .on(t.versionId, t.stepId)
      .where(sql`${t.status} = 'open'`),
    index('workflow_digests_unposted')
      .on(t.openedAt)
      .where(sql`${t.status} in ('open', 'posting')`),
  ],
);

export const workflowStepResults = pgTable(
  'workflow_step_results',
  {
    id: id(),
    enrollmentId: uuid()
      .notNull()
      .references(() => workflowEnrollments.id, { onDelete: 'cascade' }),
    workflowId: uuid().notNull(),
    stepId: uuid().notNull(),
    attempt: integer().notNull().default(1),
    status: stepResultStatus().notNull().default('open'),
    branch: workflowBranch(),
    outcome: text(),
    failureCode: text(),
    failureDetail: jsonb().$type<WorkflowFailureDetail>(),
    digestId: uuid().references(() => workflowDigests.id),
    enteredAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    unique().on(t.enrollmentId, t.stepId),
    index().on(t.workflowId, t.enteredAt, t.stepId),
    index('workflow_step_results_failed')
      .on(t.workflowId, t.stepId)
      .where(sql`${t.status} = 'failed'`),
    index().on(t.digestId),
    check(
      'workflow_step_results_failure',
      sql`(${t.status} = 'failed') = (${t.failureCode} is not null)`,
    ),
    check(
      'workflow_step_results_finished',
      sql`(${t.status} = 'open') = (${t.finishedAt} is null)`,
    ),
  ],
);

export const workflowSends = pgTable(
  'workflow_sends',
  {
    id: id(),
    stepResultId: uuid().references(() => workflowStepResults.id, { onDelete: 'cascade' }),
    digestId: uuid().references(() => workflowDigests.id, { onDelete: 'cascade' }),
    attempt: integer().notNull(),
    status: sendStatus().notNull().default('sending'),
    httpStatus: integer(),
    remoteId: text(),
    createdAt: now(),
    answeredAt: instant(),
  },
  (t) => [
    unique().on(t.stepResultId, t.attempt),
    unique().on(t.digestId, t.attempt),
    check('workflow_sends_owner', sql`num_nonnulls(${t.stepResultId}, ${t.digestId}) = 1`),
  ],
);

export const workflowTests = pgTable(
  'workflow_tests',
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    workflowId: uuid(),
    requestId: uuid().notNull(),
    userId: text().notNull(),
    definition: jsonb().$type<WorkflowDefinition>().notNull(),
    sheetId: uuid().notNull(),
    rowId: uuid().notNull(),
    status: workflowTestStatus().notNull().default('running'),
    createdAt: now(),
    finishedAt: instant(),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.workflowId],
      foreignColumns: [workflows.workspaceId, workflows.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.sheetId],
      foreignColumns: [sheets.workspaceId, sheets.id],
    }).onDelete('cascade'),
    unique().on(t.workspaceId, t.requestId),
    index().on(t.sheetId, t.rowId),
    uniqueIndex('workflow_tests_one_running')
      .on(t.workspaceId, t.userId)
      .where(sql`${t.status} = 'running'`),
    foreignKey({
      columns: [t.sheetId, t.rowId],
      foreignColumns: [sheetRows.sheetId, sheetRows.id],
    }).onDelete('cascade'),
  ],
);

export const workflowRuns = pgTable(
  'workflow_runs',
  {
    runId: uuid()
      .primaryKey()
      .references(() => runs.id, { onDelete: 'cascade' }),
    workflowId: uuid().references(() => workflows.id, { onDelete: 'cascade' }),
    stepId: uuid().notNull(),
    testId: uuid().references(() => workflowTests.id, { onDelete: 'set null' }),
    depth: integer().notNull().default(0),
  },
  (t) => [index().on(t.workflowId), index().on(t.testId)],
);

export const workflowLookups = pgTable(
  'workflow_lookups',
  {
    stepResultId: uuid()
      .primaryKey()
      .references(() => workflowStepResults.id, { onDelete: 'cascade' }),
    sheetId: uuid().notNull(),
    rowId: uuid().notNull(),
    output: outputKind().$type<LookupOutput>().notNull(),
    runId: uuid().references(() => runs.id, { onDelete: 'set null' }),
    createdAt: now(),
  },
  (t) => [
    index('workflow_lookups_waiting')
      .on(t.sheetId, t.output)
      .where(sql`${t.runId} is null`),
    index().on(t.runId),
  ],
);

export const workflowTestSteps = pgTable(
  'workflow_test_steps',
  {
    testId: uuid()
      .notNull()
      .references(() => workflowTests.id, { onDelete: 'cascade' }),
    stepId: uuid().notNull(),
    ordinal: integer().notNull(),
    outcome: text().notNull(),
    branch: workflowBranch(),
    decidedByRuleId: uuid(),
    runId: uuid().references(() => runs.id, { onDelete: 'set null' }),
  },
  (t) => [primaryKey({ columns: [t.testId, t.stepId] }), unique().on(t.testId, t.ordinal)],
);
