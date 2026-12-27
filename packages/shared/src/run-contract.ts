import { z } from 'zod';
import { lookupOutputSchema } from './lead-fields.ts';

export const runStatuses = [
  'starting',
  'running',
  'paused',
  'stopping',
  'stopped',
  'ending',
  'ended',
  'finished',
] as const;
export const runStatusSchema = z.enum(runStatuses);

export const pauseReasons = [
  'spending_limit',
  'workspace_allowance',
  'provider_price',
  'provider_unavailable',
  'service_unavailable',
] as const;
export const pauseReasonSchema = z.enum(pauseReasons);

const count = z.number().int().min(0);
const micros = z.number().int().min(0);

export const minimumRunLimitMicros = 1000;
export const maximumRunLimitMicros = 1_000_000_000;
export const runLimitSchema = z
  .number()
  .int()
  .min(minimumRunLimitMicros)
  .max(maximumRunLimitMicros);

export const runSummarySchema = z.object({
  id: z.uuid(),
  revision: count,
  columnId: z.uuid().nullable(),
  columnName: z.string(),
  output: lookupOutputSchema,
  status: runStatusSchema,
  pauseReason: pauseReasonSchema.nullable(),
  leadCount: count,
  doneCount: count,
  found: count,
  noMatch: count,
  failed: count,
  skipped: count,
  spentMicros: micros,
  limitMicros: micros.nullable(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});

export const runBarSchema = z
  .object({ runs: z.array(runSummarySchema), leadCount: count, doneCount: count })
  .nullable();

export const usageSchema = z.object({ spentMicros: micros, allowanceMicros: micros.nullable() });

export const runRecordSchema = runSummarySchema.extend({
  sheetId: z.uuid(),
  sheetName: z.string(),
});

export const runPageSchema = z.object({ runs: z.array(runRecordSchema), runCount: count });

export const startedRunSchema = z.object({ runId: z.uuid() });

export const raiseLimitSchema = z.object({ limitMicros: runLimitSchema });

export const retryRequestSchema = z.object({ acceptRepeatCharge: z.boolean() });

export type RunStatusName = z.output<typeof runStatusSchema>;
export type PauseReasonName = z.output<typeof pauseReasonSchema>;
export type RunSummary = z.output<typeof runSummarySchema>;
export type RunBar = z.output<typeof runBarSchema>;
export type Usage = z.output<typeof usageSchema>;
export type RunRecord = z.output<typeof runRecordSchema>;
export type RunPage = z.output<typeof runPageSchema>;
