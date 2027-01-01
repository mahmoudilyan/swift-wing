import { z } from 'zod';
import { creditAmountSchema } from './credits.ts';
import { hubspotObstacles } from './hubspot-records.ts';
import { lookupOutputSchema } from './lead-fields.ts';
import {
  keepsItsList,
  otherList,
  signalActionTypes,
  signalActionsSchema,
  signalFactsSchema,
  signalHitSchema,
  signalHoldReasonSchema,
  signalKindSchema,
  signalResults,
  signalRulesFields,
  signalSettingsSchema,
  signalSources,
} from './tracked-signal.ts';
import { workflowOptionsSchema } from './workflow-contract.ts';
import { workflowFailureCodeSchema, workflowFailureDetailSchema } from './workflow-failures.ts';

export const signalPageSize = 50;
export const signalPreviewDays = 30;
export const mostPreviewCompanies = 200;

export const signalStates = ['running', 'done', 'failed', 'held', 'watching', 'wrong'] as const;
export type SignalState = (typeof signalStates)[number];
export const signalFilters = [...signalSources, ...signalStates] as const;
const signalFilterSchema = z.enum(signalFilters);
export type SignalFilter = z.output<typeof signalFilterSchema>;

const count = z.number().int().min(0);
const micros = z.number().int().min(0);
const moment = z.iso.datetime();
const actionType = z.enum(signalActionTypes);

export const signalFeedQuerySchema = z.object({
  q: z.string().trim().max(200).default(''),
  view: z
    .string()
    .max(200)
    .default('')
    .transform((text) => [...new Set(text.split(',').filter((part) => part !== ''))])
    .pipe(z.array(signalFilterSchema)),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

export const signalFeedSchema = z.object({
  total: count,
  thisMonth: count,
  matching: count,
  counts: z.record(signalFilterSchema, count),
  unnamedVisits: count,
  silentSites: z.array(
    z.object({ id: z.uuid(), domain: z.string(), lastVisitAt: moment, usualMinutes: count }),
  ),
  hits: z.array(signalHitSchema),
});
export type SignalFeed = z.output<typeof signalFeedSchema>;

const signalStepSchema = z.object({
  workflow: z.object({ id: z.uuid(), name: z.string() }),
  action: actionType.nullable(),
  state: z.enum(['running', 'done', 'failed']),
  result: z.enum(signalResults).nullable(),
  code: workflowFailureCodeSchema.nullable(),
  detail: workflowFailureDetailSchema.nullable(),
});
export type SignalStep = z.output<typeof signalStepSchema>;

export const signalHitDetailSchema = z.object({
  hit: signalHitSchema,
  about: z.object({
    industry: z.string().nullable(),
    country: z.string().nullable(),
    size: z.string().nullable(),
  }),
  visits: z.array(
    z.object({
      at: moment,
      path: z.string(),
      title: z.string(),
      seconds: count.nullable(),
      isCounted: z.boolean(),
    }),
  ),
  cameFrom: z.string().nullable(),
  steps: z.array(signalStepSchema),
  creditMicros: micros,
  listName: z.string().nullable(),
});
export type SignalHitDetail = z.output<typeof signalHitDetailSchema>;

export const signalCheckSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('off'), since: moment.nullable() }),
  z.object({ state: z.literal('site_deleted') }),
  z.object({ state: z.literal('list_deleted') }),
  z.object({ state: z.literal('account_missing') }),
  z.object({ state: z.literal('account_signed_out'), since: moment }),
  z.object({ state: z.literal('account_refused') }),
  z.object({
    state: z.literal('hubspot_not_ready'),
    obstacle: z.enum(hubspotObstacles),
    since: moment.nullable(),
    waiting: count,
  }),
  z.object({ state: z.literal('hubspot_silent'), waiting: count }),
  z.object({ state: z.literal('limit_reached'), credits: creditAmountSchema }),
  z.object({ state: z.literal('no_credits') }),
  z.object({
    state: z.literal('failing'),
    count,
    action: actionType.nullable(),
    code: workflowFailureCodeSchema.nullable(),
    detail: workflowFailureDetailSchema.nullable(),
  }),
  z.object({ state: z.literal('waiting_for_script') }),
  z.object({ state: z.literal('silent'), lastVisitAt: moment }),
  z.object({ state: z.literal('live'), lastVisitAt: moment }),
  z.object({ state: z.literal('checking'), done: count, total: count }),
  z.object({ state: z.literal('checked'), at: moment }),
  z.object({ state: z.literal('watching'), checkedAt: moment.nullable() }),
]);
export type SignalCheck = z.output<typeof signalCheckSchema>;

export const trackedSignalSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: signalKindSchema,
  watches: z.string(),
  settings: signalSettingsSchema,
  sheetId: z.uuid(),
  listName: z.string().nullable(),
  restDays: count,
  mostPerDay: count,
  monthlyLimitMicros: micros.nullable(),
  leaveOutSheetIds: z.array(z.uuid()),
  leaveOutCustomers: z.boolean(),
  actions: signalActionsSchema,
  enabled: z.boolean(),
  isDetached: z.boolean(),
  workflow: z.object({ id: z.uuid(), name: z.string(), enabled: z.boolean() }).nullable(),
  check: signalCheckSchema,
  thisMonth: count,
  heldThisMonth: count,
  creditMicros: micros,
  createdAt: moment,
});
export type TrackedSignal = z.output<typeof trackedSignalSchema>;

export const trackedSignalsSchema = z.object({
  inUse: count,
  creditMicros: micros,
  signals: z.array(trackedSignalSchema),
});
export type TrackedSignals = z.output<typeof trackedSignalsSchema>;

export const signalOptionsSchema = workflowOptionsSchema
  .pick({
    isSample: true,
    audiences: true,
    find: true,
    accounts: true,
    ads: true,
    webhooks: true,
    plan: true,
  })
  .extend({
    kinds: z.array(
      z.object({
        kind: signalKindSchema,
        needs: z.enum(['website', 'list', 'calendly', 'server']).nullable(),
        inUse: count,
      }),
    ),
    sites: z.array(z.object({ id: z.uuid(), domain: z.string(), lastVisitAt: moment.nullable() })),
    lists: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        live: z.boolean(),
        leadCount: count,
        companyCount: count,
        withoutWebsite: count,
      }),
    ),
    workflows: z.array(z.object({ id: z.uuid(), name: z.string(), enabled: z.boolean() })),
  });
export type SignalOptions = z.output<typeof signalOptionsSchema>;

export const previewSignalSchema = z.object(signalRulesFields).refine(keepsItsList, otherList);
export type PreviewSignal = z.output<typeof previewSignalSchema>;

export const signalRuleNames = ['times', 'page', 'technologies', 'change', 'left_out'] as const;

export const signalPreviewSchema = z.object({
  days: count,
  companyCount: count,
  leftOutCount: count,
  leftOut: z.partialRecord(signalHoldReasonSchema, count),
  companies: z.array(
    z.object({
      name: z.string(),
      domain: z.string(),
      happenedAt: moment,
      facts: signalFactsSchema,
      heldFor: signalHoldReasonSchema.nullable(),
    }),
  ),
  seen: z.object({ visits: count, companies: count, checked: count }),
  shutOut: z
    .object({
      rule: z.enum(signalRuleNames),
      most: count.nullable(),
      mostBy: z.string().nullable(),
      companyCount: count,
      relaxed: z.object({
        settings: signalSettingsSchema,
        leaveOutSheetIds: z.array(z.uuid()),
      }),
    })
    .nullable(),
  cost: z.object({
    lines: z.array(z.object({ output: lookupOutputSchema, count, micros, isExact: z.boolean() })),
    totalMicros: micros,
  }),
});
export type SignalPreview = z.output<typeof signalPreviewSchema>;

export const createdSignalSchema = z.object({ id: z.uuid() });
export const switchSignalSchema = z.strictObject({ enabled: z.boolean() });
