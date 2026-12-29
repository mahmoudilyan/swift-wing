import { z } from 'zod';
import { leadFieldLabels, leadFields, lookupOutputSchema } from './lead-fields.ts';

export const workflowFields = [...leadFields, 'first_name', 'last_name'] as const;
export const workflowFieldSchema = z.enum(workflowFields);
export type WorkflowField = z.output<typeof workflowFieldSchema>;

export const workflowFieldLabels: Record<WorkflowField, string> = {
  ...leadFieldLabels,
  first_name: 'First name',
  last_name: 'Last name',
};

export const fieldReferenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('field'), field: workflowFieldSchema }),
  z.object({ kind: z.literal('column'), columnId: z.uuid() }),
]);
export type FieldReference = z.output<typeof fieldReferenceSchema>;

export const workflowRuleFieldSchema = z.discriminatedUnion('kind', [
  ...fieldReferenceSchema.options,
  z.object({ kind: z.literal('hubspot') }),
]);
export type WorkflowRuleField = z.output<typeof workflowRuleFieldSchema>;

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const weekdaySchema = z.number().int().min(1).max(7);

export const workflowStartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('lead_joins_list'), sheetId: z.uuid().nullable() }),
  z.object({
    type: z.literal('value_found'),
    output: lookupOutputSchema,
    sheetId: z.uuid().nullable(),
    verifiedOnly: z.boolean(),
  }),
  z.object({
    type: z.literal('lookup_finds_nothing'),
    output: lookupOutputSchema,
    sheetId: z.uuid().nullable(),
  }),
  z.object({
    type: z.literal('schedule'),
    sheetId: z.uuid().nullable(),
    every: z.discriminatedUnion('unit', [
      z.object({ unit: z.literal('day') }),
      z.object({ unit: z.literal('week'), weekday: weekdaySchema }),
      z.object({
        unit: z.literal('month'),
        day: z.union([z.number().int().min(1).max(28), z.literal('last')]),
      }),
    ]),
    time: timeSchema,
    leads: z.enum(['all', 'new']),
  }),
  z.object({ type: z.literal('by_hand'), sheetId: z.uuid().nullable() }),
  z.object({
    type: z.literal('signal_happens'),
    sheetId: z.null(),
    signalId: z.uuid().nullable(),
  }),
]);
export type WorkflowStart = z.output<typeof workflowStartSchema>;

export const workflowStartTypes = [
  'lead_joins_list',
  'value_found',
  'lookup_finds_nothing',
  'schedule',
  'by_hand',
  'signal_happens',
] as const satisfies readonly WorkflowStart['type'][];

export const workflowRuleSchema = z.object({
  id: z.uuid(),
  field: workflowRuleFieldSchema,
  operator: z.enum(['is', 'is_not', 'contains', 'does_not_contain', 'is_over', 'is_under']),
  value: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('state'),
      state: z.enum(['empty', 'verified', 'not_verified', 'known']),
    }),
    z.object({
      kind: z.literal('text'),
      texts: z.array(z.string().trim().min(1).max(200)).max(20),
    }),
    z.object({ kind: z.literal('number'), number: z.number().nullable() }),
  ]),
});
export type WorkflowRule = z.output<typeof workflowRuleSchema>;

const stepId = { id: z.uuid() };

const findStepSchema = z.object({
  ...stepId,
  type: z.literal('find'),
  output: lookupOutputSchema,
  inputs: z.object({
    name: fieldReferenceSchema.optional(),
    company: fieldReferenceSchema.optional(),
  }),
  skipWhenFilled: z.boolean(),
});

const waitStepSchema = z.object({
  ...stepId,
  type: z.literal('wait'),
  until: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('duration'),
      amount: z.number().int().min(1).max(999),
      unit: z.enum(['minutes', 'hours', 'days']),
    }),
    z.object({ kind: z.literal('weekday'), weekday: weekdaySchema, time: timeSchema }),
    z.object({ kind: z.literal('date'), date: z.iso.date(), time: timeSchema }),
  ]),
});

const audienceStepSchema = z.object({
  ...stepId,
  type: z.literal('add_to_audience'),
  audienceId: z.uuid().nullable(),
  removeWhenLeft: z.boolean(),
});

const hubspotStepSchema = z.object({
  ...stepId,
  type: z.literal('send_to_hubspot'),
  mapping: z
    .array(
      z.object({
        property: z.string().min(1).max(200),
        label: z.string().max(200),
        source: fieldReferenceSchema.nullable(),
        fixed: z.string().trim().max(1000).nullable(),
      }),
    )
    .max(50),
});

const slackStepSchema = z.object({
  ...stepId,
  type: z.literal('post_to_slack'),
  channel: z.object({ id: z.string().min(1).max(50), name: z.string().max(100) }).nullable(),
  each: z.enum(['lead', 'group']),
  message: z.string().trim().max(2000),
});

const webhookStepSchema = z.object({
  ...stepId,
  type: z.literal('call_webhook'),
  url: z.string().trim().max(2000),
});

const listStepSchema = z.object({
  ...stepId,
  type: z.literal('change_list'),
  action: z.enum(['add', 'take_out']),
  sheetId: z.uuid().nullable(),
});

export const leafStepSchema = z.discriminatedUnion('type', [
  findStepSchema,
  waitStepSchema,
  audienceStepSchema,
  hubspotStepSchema,
  slackStepSchema,
  webhookStepSchema,
  listStepSchema,
]);
export type LeafStep = z.output<typeof leafStepSchema>;

export type IfElseStep = {
  id: string;
  type: 'if_else';
  join: 'and' | 'or';
  rules: WorkflowRule[];
  yes: WorkflowStep[];
  no: WorkflowStep[];
};
export type WorkflowStep = LeafStep | IfElseStep;

const ifElseStepSchema: z.ZodType<IfElseStep> = z.object({
  ...stepId,
  type: z.literal('if_else'),
  join: z.enum(['and', 'or']),
  rules: z.array(workflowRuleSchema).max(10),
  get yes() {
    return pathSchema;
  },
  get no() {
    return pathSchema;
  },
});

const maximumReadableSteps = 100;

const pathSchema: z.ZodType<WorkflowStep[]> = z.lazy(() =>
  z.array(z.union([leafStepSchema, ifElseStepSchema])).max(maximumReadableSteps),
);

function countSteps(steps: readonly WorkflowStep[]): number {
  return steps.reduce(
    (total, step) =>
      total + 1 + (step.type === 'if_else' ? countSteps(step.yes) + countSteps(step.no) : 0),
    0,
  );
}

const maximumNesting = 64;

function isReadablyNested(value: unknown): boolean {
  let layer = [value];
  for (let depth = 0; depth < maximumNesting && layer.length > 0; depth += 1) {
    layer = layer.flatMap((item): unknown[] =>
      typeof item === 'object' && item !== null ? Object.values(item) : [],
    );
  }
  return layer.length === 0;
}

export const workflowDefinitionSchema = z
  .unknown()
  .refine(isReadablyNested)
  .pipe(
    z.object({
      schema: z.literal(1),
      timeZone: z.string().min(1).max(64),
      start: workflowStartSchema.nullable(),
      steps: pathSchema.refine((steps) => countSteps(steps) <= maximumReadableSteps),
    }),
  );
export type WorkflowDefinition = z.output<typeof workflowDefinitionSchema>;
