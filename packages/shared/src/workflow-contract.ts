import { z } from 'zod';
import { leadFieldSchema, lookupOutputSchema } from './lead-fields.ts';
import { leadSelectionSchema } from './lead-view.ts';
import { nameSchema } from './sheet-contract.ts';
import { signalKindSchema } from './tracked-signal.ts';
import { accountStates, adPlatforms } from './workflow-context.ts';
import { workflowDefinitionSchema } from './workflow-definition.ts';
import { workflowProblemSchema } from './workflow-problem.ts';
import { workflowFailureCodeSchema, workflowFailureDetailSchema } from './workflow-failures.ts';

export const maximumWorkflowBytes = 128 * 1024;
export const maximumHandStarts = 5000;
export const workflowPageSize = 100;
export const failurePageSize = 25;

const count = z.number().int().min(0);
const micros = z.number().int().min(0);
const moment = z.iso.datetime();
const branchSchema = z.enum(['yes', 'no']);
const versionSchema = z.number().int().min(1);

export const workflowStateKinds = [
  'failed',
  'list_deleted',
  'no_credits',
  'our_problem',
  'running',
  'waiting',
  'finished',
  'not_run',
] as const;

export const workflowStateSchema = z.object({
  kind: z.enum(workflowStateKinds),
  reason: z.string().nullable(),
  failedStepId: z.uuid().nullable(),
  leadCount: count,
  onTheirWay: count,
  at: moment.nullable(),
});

export const workflowProblemsSchema = z.object({
  error: z.string(),
  problems: z.array(workflowProblemSchema),
});

export const workflowFilterSchema = z.enum(['on', 'off', 'failed']);

export const workflowListQuerySchema = z.object({
  search: z.string().trim().max(200).default(''),
  state: z
    .string()
    .max(50)
    .default('')
    .transform((text) => text.split(',').filter((part) => part !== ''))
    .pipe(z.array(workflowFilterSchema)),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

export const workflowSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  startsWhen: z.string(),
  enabled: z.boolean(),
  state: workflowStateSchema,
  leadCount: count,
  creditMicros: micros,
});

export const workflowListSchema = z.object({
  total: count,
  inUse: count,
  matching: count,
  workflows: z.array(workflowSummarySchema),
});

export const createWorkflowSchema = z.object({
  requestId: z.uuid(),
  name: nameSchema,
  definition: workflowDefinitionSchema,
});
export const createdWorkflowSchema = z.object({ id: z.uuid(), version: versionSchema });

export const saveWorkflowSchema = z.object({
  baseVersion: versionSchema,
  definition: workflowDefinitionSchema,
});
export const savedWorkflowSchema = z.object({ version: versionSchema, onTheirWay: count });

export const changeWorkflowSchema = z.union([
  z.strictObject({ name: nameSchema }),
  z.strictObject({ enabled: z.boolean() }),
]);
export const changedWorkflowSchema = z.object({
  name: z.string(),
  enabled: z.boolean(),
  onTheirWay: count,
});

export const workflowStatisticsSchema = z.object({
  started: count,
  finished: count,
  creditMicros: micros,
  lastFinishedAt: moment.nullable(),
  nextWakeAt: moment.nullable(),
  steps: z.record(z.uuid(), z.object({ reached: count, yes: count, no: count, failed: count })),
});

export const workflowDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  enabled: z.boolean(),
  version: versionSchema,
  definition: workflowDefinitionSchema,
  state: workflowStateSchema,
  problems: z.array(workflowProblemSchema),
  statistics: workflowStatisticsSchema,
});

export const workflowFailuresSchema = z.object({
  reached: count,
  failed: count,
  reasons: z.array(
    z.object({
      code: workflowFailureCodeSchema,
      detail: workflowFailureDetailSchema.nullable(),
      count,
    }),
  ),
  leads: z.array(
    z.object({
      enrollmentId: z.uuid(),
      sheetId: z.uuid(),
      rowId: z.uuid(),
      name: z.string(),
      company: z.string(),
      code: workflowFailureCodeSchema,
    }),
  ),
});

export const sendAgainSchema = z.object({ version: versionSchema });
export const sentAgainSchema = z.object({ sent: count, skipped: count });

export const startWorkflowSchema = z.object({
  requestId: z.uuid(),
  sheetId: z.uuid(),
  selection: leadSelectionSchema,
});
export const startedWorkflowSchema = z.object({ started: count, skipped: count });

export const workflowTestOutcomes = [
  'found_verified',
  'found',
  'not_found',
  'already_had',
  'lookup_failed',
  'no_credits',
  'no_input_column',
  'decided',
  'not_waited',
  'not_sent',
  'needs_email',
  'do_not_contact',
  'would_join',
  'would_leave',
  'already_there',
  'already_gone',
  'hubspot_not_ready',
] as const;
export const workflowTestOutcomeSchema = z.enum(workflowTestOutcomes);

export const startWorkflowTestSchema = z.object({
  requestId: z.uuid(),
  workflowId: z.uuid().nullable(),
  definition: workflowDefinitionSchema,
  sheetId: z.uuid(),
  rowId: z.uuid(),
});
export const startedWorkflowTestSchema = z.object({ id: z.uuid() });

export const workflowTestSchema = z.object({
  id: z.uuid(),
  status: z.enum(['running', 'finished', 'failed']),
  lead: z.object({ name: z.string(), company: z.string() }),
  milliseconds: count,
  creditMicros: micros,
  steps: z.array(
    z.object({
      stepId: z.uuid(),
      outcome: workflowTestOutcomeSchema,
      value: z.string().nullable(),
      branch: branchSchema.nullable(),
      decidedByRuleId: z.uuid().nullable(),
      creditMicros: micros,
    }),
  ),
});

const accountOptionSchema = z.object({
  state: z.enum(accountStates),
  name: z.string().nullable(),
  since: moment.nullable(),
});
const findOptionSchema = z.object({
  priceMicros: micros,
  exact: z.boolean(),
  setUp: z.boolean(),
});

const signalOptionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: signalKindSchema,
  watches: z.string(),
  restDays: count,
  enabled: z.boolean(),
  month: z.object({ wentIn: count, leftOut: count }),
});

export const workflowOptionsSchema = z.object({
  isSample: z.boolean(),
  lists: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      live: z.boolean(),
      columns: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          field: leadFieldSchema.nullable(),
          output: lookupOutputSchema.nullable(),
        }),
      ),
    }),
  ),
  audiences: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      platforms: z.array(z.object({ platform: z.enum(adPlatforms), state: z.enum(accountStates) })),
    }),
  ),
  signals: z.array(signalOptionSchema),
  find: z.record(lookupOutputSchema, findOptionSchema),
  accounts: z.object({
    hubspot: accountOptionSchema.extend({ readsCompanies: z.boolean() }),
    slack: accountOptionSchema,
  }),
  ads: z.object({ state: z.enum(accountStates) }),
  webhooks: z.object({
    setUp: z.boolean(),
    allowsPrivate: z.boolean(),
    signingSecret: z.string().nullable(),
  }),
  plan: z.object({ left: z.number().nullable() }),
});

export const leadOptionsQuerySchema = z.object({
  sheetId: z.uuid(),
  search: z.string().trim().max(200).default(''),
});
export const leadOptionsSchema = z.array(
  z.object({ rowId: z.uuid(), name: z.string(), company: z.string() }),
);
export const handWorkflowsQuerySchema = z.object({ sheetId: z.uuid() });
export const handWorkflowsSchema = z.array(z.object({ id: z.uuid(), name: z.string() }));
export const channelOptionsQuerySchema = z.object({
  search: z.string().trim().max(200).default(''),
});
export const channelOptionsSchema = z.array(z.object({ id: z.string(), name: z.string() }));
export const propertyOptionsSchema = z.array(z.object({ name: z.string(), label: z.string() }));

export type WorkflowState = z.output<typeof workflowStateSchema>;
export type WorkflowFilter = z.output<typeof workflowFilterSchema>;
export type WorkflowSummary = z.output<typeof workflowSummarySchema>;
export type WorkflowList = z.output<typeof workflowListSchema>;
export type WorkflowStatistics = z.output<typeof workflowStatisticsSchema>;
export type WorkflowDetail = z.output<typeof workflowDetailSchema>;
export type WorkflowFailures = z.output<typeof workflowFailuresSchema>;
export type WorkflowTestOutcome = z.output<typeof workflowTestOutcomeSchema>;
export type WorkflowTest = z.output<typeof workflowTestSchema>;
export type WorkflowOptions = z.output<typeof workflowOptionsSchema>;
