import { z } from 'zod';
import { nameSchema } from './sheet-contract.ts';
import { technologySchema } from './technology-catalog.ts';
import { workflowFailureCodeSchema, workflowFailureDetailSchema } from './workflow-failures.ts';

export const signalKinds = ['page_viewed', 'form_sent', 'technology_changed'] as const;
export const signalKindSchema = z.enum(signalKinds);
export type SignalKind = z.output<typeof signalKindSchema>;

export const signalHoldReasons = [
  'resting',
  'daily_limit',
  'do_not_contact',
  'own_company',
  'left_out',
  'list_full',
] as const;
export const signalHoldReasonSchema = z.enum(signalHoldReasons);
export type SignalHoldReason = z.output<typeof signalHoldReasonSchema>;

export const signalSources = ['script', 'form', 'link', 'website_check'] as const;
export const signalSourceSchema = z.enum(signalSources);
export type SignalSource = z.output<typeof signalSourceSchema>;

export const maximumRestDays = 90;
export const maximumSignalsPerDay = 1000;
export const defaultRestDays = 7;
export const defaultSignalsPerDay = 50;
export const maximumWatchedTechnologies = 20;
export const maximumLeftOutLists = 20;
export const longestPathPart = 200;

const givenId = z.uuid().toLowerCase();
const pathContains = z
  .string()
  .trim()
  .max(longestPathPart)
  .refine((text) => !text.includes('\0'));

export const signalSettingsSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('page_viewed'),
    siteId: givenId,
    pathContains,
    times: z.number().int().min(1).max(50),
    withinDays: z.number().int().min(1).max(30),
  }),
  z.object({ kind: z.literal('form_sent'), siteId: givenId, pathContains }),
  z.object({
    kind: z.literal('technology_changed'),
    sheetId: givenId,
    technologies: z
      .array(technologySchema)
      .min(1)
      .max(maximumWatchedTechnologies)
      .transform((slugs) => [...new Set(slugs)]),
    change: z.enum(['started', 'stopped', 'any']),
  }),
]);
export type SignalSettings = z.output<typeof signalSettingsSchema>;

export const signalActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('find_email') }),
  z.object({ type: z.literal('find_phone') }),
  z.object({
    type: z.literal('post_to_slack'),
    channel: z.object({ id: z.string().min(1).max(50), name: z.string().max(100) }),
  }),
  z.object({ type: z.literal('send_to_hubspot') }),
  z.object({
    type: z.literal('call_webhook'),
    url: z
      .string()
      .trim()
      .max(2000)
      .pipe(z.url({ protocol: /^https?$/ })),
  }),
  z.object({ type: z.literal('add_to_audience'), audienceId: givenId }),
  z.object({ type: z.literal('start_workflow'), workflowId: givenId }),
]);
export type SignalAction = z.output<typeof signalActionSchema>;
export type SignalActionType = SignalAction['type'];
export const signalActionTypes = [
  'find_email',
  'find_phone',
  'post_to_slack',
  'send_to_hubspot',
  'call_webhook',
  'add_to_audience',
  'start_workflow',
] as const satisfies readonly SignalActionType[];

export const signalActionsSchema = z
  .array(signalActionSchema)
  .max(signalActionTypes.length)
  .refine((actions) => new Set(actions.map(({ type }) => type)).size === actions.length, {
    error: 'Use each action once.',
  });

export const signalRulesFields = {
  sheetId: givenId,
  settings: signalSettingsSchema,
  restDays: z.number().int().min(0).max(maximumRestDays).default(defaultRestDays),
  mostPerDay: z.number().int().min(1).max(maximumSignalsPerDay).default(defaultSignalsPerDay),
  leaveOutSheetIds: z
    .array(givenId)
    .max(maximumLeftOutLists)
    .transform((ids) => [...new Set(ids)])
    .default([]),
  actions: signalActionsSchema,
};
const signalFields = { name: nameSchema, ...signalRulesFields };

export function keepsItsList({ settings, sheetId }: { settings: SignalSettings; sheetId: string }) {
  return settings.kind !== 'technology_changed' || settings.sheetId === sheetId;
}
export const otherList = { path: ['sheetId'], error: 'Companies stay in the list you watch.' };

export const trackedSignalInputSchema = z.object(signalFields).refine(keepsItsList, otherList);
export type TrackedSignalInput = z.output<typeof trackedSignalInputSchema>;

export const createTrackedSignalSchema = z
  .object({ requestId: givenId, ...signalFields })
  .refine(keepsItsList, otherList);
export type CreateTrackedSignal = z.output<typeof createTrackedSignalSchema>;

export const signalFactsSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('page_viewed'),
    path: z.string(),
    title: z.string(),
    times: z.number().int().min(1),
    withinDays: z.number().int().min(1),
    pages: z.number().int().min(1).optional(),
  }),
  z.object({ kind: z.literal('form_sent'), path: z.string() }),
  z.object({
    kind: z.literal('technology_changed'),
    technology: z.string(),
    change: z.enum(['started', 'stopped']),
  }),
]);
export type SignalFacts = z.output<typeof signalFactsSchema>;

export const signalResults = [
  'email_found',
  'had_email',
  'no_email',
  'phone_found',
  'had_phone',
  'no_phone',
  'posted_to_slack',
  'sent_to_hubspot',
  'webhook_called',
  'added_to_audience',
] as const;
export type SignalResult = (typeof signalResults)[number];

const results = z.array(z.enum(signalResults));
const action = z.enum(signalActionTypes).nullable();

export const signalOutcomeSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('running'), action, results }),
  z.object({ state: z.literal('done'), results }),
  z.object({
    state: z.literal('failed'),
    action,
    results,
    code: workflowFailureCodeSchema.nullable(),
    detail: workflowFailureDetailSchema.nullable(),
  }),
  z.object({ state: z.literal('held'), reason: signalHoldReasonSchema }),
  z.object({ state: z.literal('watching') }),
  z.object({ state: z.literal('wrong') }),
]);
export type SignalOutcome = z.output<typeof signalOutcomeSchema>;

export const signalHitSchema = z.object({
  id: z.uuid(),
  happenedAt: z.iso.datetime(),
  company: z.object({ name: z.string(), domain: z.string() }),
  person: z.object({ name: z.string().nullable(), email: z.string().nullable() }).nullable(),
  signal: z.object({ id: z.uuid(), name: z.string(), kind: signalKindSchema }),
  facts: signalFactsSchema,
  source: signalSourceSchema,
  outcome: signalOutcomeSchema,
  lead: z.object({ listId: z.uuid(), leadId: z.uuid() }).nullable(),
  isNew: z.boolean(),
});
export type SignalHit = z.output<typeof signalHitSchema>;
