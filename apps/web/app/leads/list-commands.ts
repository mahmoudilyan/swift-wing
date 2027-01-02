import {
  cellEditSchema,
  columnNameSchema,
  createdColumnSchema,
  deletedColumnSchema,
  deletedLeadsSchema,
  doNotContactAnswerSchema,
  editedLeadSchema,
  estimateRequestSchema,
  leadSelectionSchema,
  newEnrichmentColumnSchema,
  newRunSchema,
  runEstimateSchema,
  startedRunSchema,
} from '@swift-wing/shared';
import { z } from 'zod';

const columnId = z.uuid();
const leadId = z.uuid();

export const listCommandSchema = z.discriminatedUnion('intent', [
  cellEditSchema.extend({ intent: z.literal('edit-cell'), leadId, columnId }),
  z.object({
    intent: z.literal('retry-cell'),
    leadId,
    columnId,
    acceptRepeatCharge: z.boolean(),
  }),
  z.object({ intent: z.literal('delete-leads'), selection: leadSelectionSchema }),
  z.object({ intent: z.literal('do-not-contact'), leadIds: z.array(leadId).min(1) }),
  columnNameSchema.extend({ intent: z.literal('rename-column'), columnId }),
  z.object({ intent: z.literal('delete-column'), columnId }),
  newEnrichmentColumnSchema.extend({ intent: z.literal('add-column') }),
  estimateRequestSchema.extend({ intent: z.literal('estimate'), columnId }),
  newRunSchema.extend({ intent: z.literal('start-run'), columnId }),
  z.object({ intent: z.literal('stop-adding') }),
]);

export type ListCommand = z.input<typeof listCommandSchema>;

const nothing = z.unknown();

const answerSchemas = {
  'edit-cell': editedLeadSchema,
  'retry-cell': startedRunSchema,
  'delete-leads': deletedLeadsSchema,
  'do-not-contact': doNotContactAnswerSchema,
  'rename-column': nothing,
  'delete-column': deletedColumnSchema,
  'add-column': createdColumnSchema,
  estimate: runEstimateSchema,
  'start-run': startedRunSchema,
  'stop-adding': nothing,
} as const satisfies Record<ListCommand['intent'], z.ZodType>;

export type ListIntent = keyof typeof answerSchemas;
export type ListAnswer<Intent extends ListIntent> = z.output<(typeof answerSchemas)[Intent]>;

export const listAnswerSchemas: { [Intent in ListIntent]: z.ZodType<ListAnswer<Intent>> } =
  answerSchemas;
