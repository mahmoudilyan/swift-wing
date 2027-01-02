import { z } from 'zod';
import { tickKinds } from './ad-ticks.ts';
import { chosenCountriesSchema, companyCountriesSchema } from './company-countries.ts';
import { adPlatformSchema, platformConnectionSchema } from './connection-contract.ts';
import { leftOutReasons } from './decide-ad-lead.ts';
import { isBlank } from './lead-values.ts';
import { longestAgreementAnswer } from './list-contract.ts';

const count = z.number().int().min(0);
const time = z.iso.datetime();

export const longestAudienceName = 100;
export const syncPageSize = 50;
export const mostAnswers = 500;

export const targetStates = [
  'list_deleted',
  'signed_out',
  'disconnected',
  'sample_data',
  'paused',
  'failed',
  'sending',
  'matching',
  'no_answer',
  'too_small',
  'up_to_date',
] as const;
export type TargetState = (typeof targetStates)[number];

export const syncFailures = [
  'signed_out',
  'no_permission',
  'terms_not_accepted',
  'account_closed',
  'too_many_audiences',
  'blocked',
  'in_use',
  'not_eligible',
  'refused',
  'no_answer',
] as const;
export type SyncFailureKind = (typeof syncFailures)[number];

export const syncKinds = ['first', 'daily', 'change', 'manual', 'repair'] as const;

export const matchSchema = z.object({ name: z.boolean(), email: z.boolean(), phone: z.boolean() });
export type AudienceMatch = z.output<typeof matchSchema>;

export const audienceTargetSchema = z.object({
  id: z.uuid(),
  platform: adPlatformSchema,
  accountName: z.string().nullable(),
  state: z.enum(targetStates),
  failure: z.enum(syncFailures).nullable(),
  matched: z.object({ count, isExact: z.boolean() }).nullable(),
  leadCount: count,
  leavingCount: count,
  lastSyncedAt: time.nullable(),
  isConnected: z.boolean(),
  isRemoved: z.boolean(),
});
export type AudienceTarget = z.output<typeof audienceTargetSchema>;

export const audienceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  list: z.object({ id: z.uuid(), name: z.string(), isDeleted: z.boolean() }).nullable(),
  targets: z.array(audienceTargetSchema),
});
export type AudienceSummary = z.output<typeof audienceSummarySchema>;
export const audienceListSchema = z.object({ audiences: z.array(audienceSummarySchema) });

export const leftOutGroupSchema = z.object({
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  reason: z.enum(leftOutReasons),
  count,
});
export type LeftOutGroup = z.output<typeof leftOutGroupSchema>;

const syncedLeftOutSchema = z.object({
  platform: adPlatformSchema,
  countedAt: time,
  groups: z.array(leftOutGroupSchema),
});
export type SyncedLeftOut = z.output<typeof syncedLeftOutSchema>;

export const audienceDetailSchema = audienceSummarySchema.extend({
  match: matchSchema,
  isPaused: z.boolean(),
  isDeleted: z.boolean(),
  dailyMinute: z.number().int().min(0).max(1439),
  createdByName: z.string(),
  createdAt: time,
  hasCompanyCountries: z.boolean(),
  closingCountries: z.array(z.string()),
  leftOut: z.array(syncedLeftOutSchema),
  unconfirmed: z.array(
    z.object({
      platform: adPlatformSchema,
      leftOut: count,
      kept: count,
      otherAnswers: count,
      otherKept: count,
      asks: z.enum(['first', 'again', 'uncounted']).nullable(),
    }),
  ),
});
export type AudienceDetail = z.output<typeof audienceDetailSchema>;

export const audienceOptionsSchema = z.object({
  lists: z.array(z.object({ id: z.uuid(), name: z.string(), leadCount: count })),
  platforms: z.array(platformConnectionSchema),
  names: z.array(z.string()),
  companyCountries: z.array(z.string()).nullable(),
});
export type AudienceOptions = z.output<typeof audienceOptionsSchema>;

function hasNoRepeats(texts: readonly string[]) {
  return new Set(texts).size === texts.length;
}

const adPlatformsSchema = z.array(adPlatformSchema).max(3).refine(hasNoRepeats);

export function canConfirmAnswer(answer: string) {
  return !isBlank(answer) && !answer.includes('\0') && answer.length <= longestAgreementAnswer;
}

const ticksSchema = z.object({
  answers: z
    .array(z.string().refine(canConfirmAnswer))
    .max(mostAnswers)
    .refine(hasNoRepeats)
    .default([]),
  usNotice: z.boolean().default(false),
  google: z.boolean().default(false),
});
export type AudienceTicks = z.output<typeof ticksSchema>;

export const audienceInputSchema = z.object({
  name: z.string().trim().min(1).max(longestAudienceName),
  platforms: adPlatformsSchema.min(1),
  match: matchSchema,
  ticks: ticksSchema.prefault({}),
  companyCountries: chosenCountriesSchema.optional(),
});
export type AudienceInput = z.output<typeof audienceInputSchema>;

export const createAudienceSchema = audienceInputSchema.extend({
  requestId: z.uuid(),
  listId: z.uuid(),
});
export type CreateAudience = z.output<typeof createAudienceSchema>;

export const createdAudienceSchema = z.object({ id: z.uuid() });

export const estimateInputSchema = z
  .object({
    listId: z.uuid().nullable(),
    platforms: adPlatformsSchema,
    match: matchSchema,
    companyCountries: companyCountriesSchema.optional(),
    audienceId: z.uuid().optional(),
  })
  .refine(({ audienceId, listId }) => listId !== null || audienceId !== undefined);
export type EstimateInput = z.output<typeof estimateInputSchema>;

export const nobodyReasons = [
  'no_emails',
  'no_emails_or_phones',
  'no_phones',
  'no_names',
  'found_details',
] as const;
export type NobodyReason = (typeof nobodyReasons)[number];

const tickStateSchema = z.object({
  waiting: count,
  given: z
    .object({
      byName: z.string(),
      at: time,
      platforms: z.array(adPlatformSchema),
      ways: z.array(matchSchema.keyof()),
    })
    .nullable(),
});
export type TickState = z.output<typeof tickStateSchema>;

export const tickNeedsSchema = z.object({
  answers: z.array(z.object({ how: z.string(), count, isNew: z.boolean() })).max(mostAnswers),
  otherAnswers: count,
  hasUsPeople: z.boolean(),
  hasGooglePeople: z.boolean(),
  agreement: tickStateSchema,
  usNotice: tickStateSchema,
  google: tickStateSchema,
  waitingFor: z.array(z.object({ kinds: z.array(z.enum(tickKinds)), count })),
});
export type TickNeeds = z.output<typeof tickNeedsSchema>;

const platformCountSchema = z.object({
  upTo: count,
  about: count.nullable(),
  nobodyBecause: z.enum(nobodyReasons).nullable(),
  leftOut: z.array(leftOutGroupSchema),
});
export type PlatformCount = z.output<typeof platformCountSchema>;

const platformEstimateSchema = platformCountSchema.extend({
  platform: adPlatformSchema,
  withoutTicks: z.array(platformCountSchema.extend({ missing: z.array(z.enum(tickKinds)) })),
});
export type PlatformEstimate = z.output<typeof platformEstimateSchema>;

export const estimateSchema = z.object({
  leadCount: count,
  withNameAndCompany: count,
  withEmail: count,
  withPhone: count,
  platforms: z.array(platformEstimateSchema),
  needs: tickNeedsSchema,
});
export type Estimate = z.output<typeof estimateSchema>;

export const audienceSyncSchema = z.object({
  id: z.uuid(),
  platform: adPlatformSchema,
  kind: z.enum(syncKinds),
  status: z.enum(['running', 'finished', 'failed']),
  failure: z.enum(syncFailures).nullable(),
  startedAt: time,
  planned: count.nullable(),
  added: count,
  removed: count,
  refused: count,
  notRemoved: count,
  leftOut: count,
});
export type AudienceSync = z.output<typeof audienceSyncSchema>;

export const syncsSchema = z.object({
  syncs: z.array(audienceSyncSchema).max(syncPageSize),
  olderBefore: z.uuid().nullable(),
});
export type AudienceSyncs = z.output<typeof syncsSchema>;
