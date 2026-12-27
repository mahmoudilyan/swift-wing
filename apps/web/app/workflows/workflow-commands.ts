import {
  changedWorkflowSchema,
  createWorkflowSchema,
  createdWorkflowSchema,
  nameSchema,
  saveWorkflowSchema,
  savedWorkflowSchema,
  sendAgainSchema,
  sentAgainSchema,
  startWorkflowSchema,
  startWorkflowTestSchema,
  startedWorkflowSchema,
  startedWorkflowTestSchema,
} from '@swift-wing/shared';
import { z } from 'zod';

const workflowId = z.uuid();

export const workflowCommandSchema = z.discriminatedUnion('intent', [
  createWorkflowSchema.extend({ intent: z.literal('create') }),
  saveWorkflowSchema.extend({ intent: z.literal('save'), workflowId }),
  z.object({ intent: z.literal('switch'), workflowId, enabled: z.boolean() }),
  z.object({ intent: z.literal('rename'), workflowId, name: nameSchema }),
  z.object({ intent: z.literal('delete'), workflowId }),
  sendAgainSchema.extend({ intent: z.literal('send-again'), workflowId, stepId: z.uuid() }),
  startWorkflowSchema.extend({ intent: z.literal('start'), workflowId }),
  startWorkflowTestSchema.omit({ workflowId: true }).extend({
    intent: z.literal('test'),
    workflowId: workflowId.nullable(),
  }),
]);

export type WorkflowCommand = z.input<typeof workflowCommandSchema>;

const answerSchemas = {
  create: createdWorkflowSchema,
  save: savedWorkflowSchema,
  switch: changedWorkflowSchema,
  rename: changedWorkflowSchema,
  delete: z.unknown(),
  'send-again': sentAgainSchema,
  start: startedWorkflowSchema,
  test: startedWorkflowTestSchema,
} as const satisfies Record<WorkflowCommand['intent'], z.ZodType>;

export type WorkflowIntent = keyof typeof answerSchemas;
export type WorkflowAnswer<Intent extends WorkflowIntent> = z.output<
  (typeof answerSchemas)[Intent]
>;

export const workflowAnswerSchemas: {
  [Intent in WorkflowIntent]: z.ZodType<WorkflowAnswer<Intent>>;
} = answerSchemas;
