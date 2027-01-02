import { z } from 'zod';
import { columnFieldSchema, columnOutputSchema } from './lead-fields.ts';
import { leadSelectionSchema, longestCellValue } from './lead-view.ts';
import { listBuildSchema, listSourceSchema } from './list-contract.ts';
import { runBarSchema, runLimitSchema, usageSchema } from './run-contract.ts';
import { nameSchema } from './sheet-contract.ts';
import { signalFactsSchema } from './tracked-signal.ts';

export const leadPageSize = 200;
export const maximumLiveRows = 80;

const count = z.number().int().min(0);
const micros = z.number().int().min(0);

export const cellStatuses = [
  'not_run',
  'queued',
  'looking_up',
  'trying_again',
  'found',
  'no_match',
  'failed',
  'capped',
  'missing_input',
] as const;

export const cellSchema = z.object({
  status: z.enum(cellStatuses),
  reason: z
    .enum([
      'timed_out',
      'failed',
      'name',
      'company',
      'domain',
      'instagram',
      'tiktok',
      'linkedin_url',
    ])
    .nullable(),
  tryNumber: z.number().int().nullable(),
  isTyped: z.boolean(),
});

export const latestSignalSchema = z.object({
  hitId: z.uuid(),
  happenedAt: z.iso.datetime(),
  facts: signalFactsSchema,
});

export const leadSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  values: z.record(z.string(), z.string()),
  cells: z.record(z.string(), cellSchema),
  costMicros: micros.nullable(),
  latestSignal: latestSignalSchema.nullable(),
});

export const columnProgressSchema = z.object({
  state: z.enum(['not_run', 'active', 'paused', 'done']),
  done: count,
  total: count,
  found: count,
});

export const listColumnSchema = z.object({
  id: z.uuid(),
  key: z.number().int(),
  name: z.string(),
  kind: z.enum(['text', 'waterfall']),
  field: columnFieldSchema.nullable(),
  width: z.number().int(),
  output: columnOutputSchema.nullable(),
  failedCount: count,
  progress: columnProgressSchema.nullable(),
});

const listState = {
  leadCount: count,
  signalLeadCount: count,
  build: listBuildSchema.nullable(),
  columns: z.array(listColumnSchema),
  runBar: runBarSchema,
  usage: usageSchema,
};

export const listHeadSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  source: listSourceSchema,
  isLive: z.boolean(),
  isEnrichmentAvailable: z.boolean(),
  ...listState,
});

export const leadPageSchema = z.object({ leads: z.array(leadSchema), matchCount: count });

export const liveLeadsSchema = z.object({ leads: z.array(leadSchema), ...listState });

export const leadLookupSchema = z.object({
  columnId: z.uuid(),
  value: z.string().nullable(),
  verification: z.enum(['verified', 'unverified', 'no_status']).nullable(),
  source: z.string().nullable(),
  note: z.enum(['opted_out', 'do_not_contact']).nullable(),
  lastFailed: z.boolean(),
  inputs: z.array(z.object({ label: z.string(), value: z.string() })),
  milliseconds: count.nullable(),
  costMicros: micros.nullable(),
});

export const leadDetailSchema = z.object({
  lead: leadSchema,
  leadCount: count,
  lookups: z.array(leadLookupSchema),
});

export const cellEditSchema = z.object({
  value: z
    .string()
    .max(longestCellValue)
    .refine((value) => !value.includes('\0'))
    .nullable(),
});

export const editedLeadSchema = z.object({ lead: leadSchema, isDateDeleted: z.boolean() });

export const selectionRequestSchema = z.object({ selection: leadSelectionSchema });
export const deletedLeadsSchema = z.object({ deletedCount: count });
export const deletedColumnSchema = z.object({ deletedDateCount: count });

export const inputChoices = ['name', 'company', 'domain', 'linkedin_url'] as const;
export type InputChoice = (typeof inputChoices)[number];

export const enrichmentOptionsSchema = z.object({
  options: z.array(
    z.object({
      output: columnOutputSchema,
      isTaken: z.boolean(),
      maximumMicros: micros,
      withoutAnswerMicros: micros,
      leftOutCount: count,
      inputs: z.array(z.enum(inputChoices)),
    }),
  ),
  columns: z.array(
    z.object({ id: z.uuid(), name: z.string(), field: columnFieldSchema.nullable() }),
  ),
});

export const newEnrichmentColumnSchema = z.object({
  output: columnOutputSchema,
  inputs: z.partialRecord(z.enum(inputChoices), z.uuid()),
});
export const createdColumnSchema = z.object({ columnId: z.uuid() });
export const columnNameSchema = z.object({ name: nameSchema });

export const runGroupsSchema = z.object({
  failed: z.boolean(),
  notFound: z.boolean(),
  found: z.boolean(),
  typed: z.boolean(),
});

export const estimateRequestSchema = z.object({
  selection: leadSelectionSchema,
  include: runGroupsSchema,
});

export const runEstimateSchema = z.object({
  scopeCount: count,
  runCount: count,
  heldCount: count,
  counts: z.object({ failed: count, notFound: count, found: count, typed: count }),
  perLeadMicros: micros,
  withoutAnswerMicros: micros,
  mostMicros: micros,
  defaultLimitMicros: micros,
  usage: usageSchema,
});

export const newRunSchema = estimateRequestSchema.extend({
  limitMicros: runLimitSchema.nullable(),
});

export type LeadCell = z.output<typeof cellSchema>;
export type LatestSignal = z.output<typeof latestSignalSchema>;
export type Lead = z.output<typeof leadSchema>;
export type EditedLead = z.output<typeof editedLeadSchema>;
export type DeletedColumn = z.output<typeof deletedColumnSchema>;
export type ColumnProgress = z.output<typeof columnProgressSchema>;
export type ListColumn = z.output<typeof listColumnSchema>;
export type ListHead = z.output<typeof listHeadSchema>;
export type LeadPage = z.output<typeof leadPageSchema>;
export type LiveLeads = z.output<typeof liveLeadsSchema>;
export type LeadLookup = z.output<typeof leadLookupSchema>;
export type LeadDetail = z.output<typeof leadDetailSchema>;
export type EnrichmentOptions = z.output<typeof enrichmentOptionsSchema>;
export type RunGroups = z.output<typeof runGroupsSchema>;
export type RunEstimate = z.output<typeof runEstimateSchema>;
