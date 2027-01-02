import { z } from 'zod';
import { chosenCountriesSchema, companyCountriesSchema } from './company-countries.ts';
import { adPlatformSchema, platformConnectionSchema } from './connection-contract.ts';
import { creditAmountSchema } from './credits.ts';
import { leftOutReasons } from './decide-ad-lead.ts';

const count = z.number().int().min(0);
const time = z.iso.datetime();

export const longestAudienceName = 100;
export const syncPageSize = 50;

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

export const audienceDetailSchema = audienceSummarySchema.extend({
  match: matchSchema,
  isPaused: z.boolean(),
  isDeleted: z.boolean(),
  dailyMinute: z.number().int().min(0).max(1439),
  createdByName: z.string(),
  createdAt: time,
  withoutEmailCount: count,
  emailColumnId: z.uuid().nullable(),
  hasCompanyCountries: z.boolean(),
});
export type AudienceDetail = z.output<typeof audienceDetailSchema>;

export const audienceOptionsSchema = z.object({
  lists: z.array(z.object({ id: z.uuid(), name: z.string(), leadCount: count })),
  platforms: z.array(platformConnectionSchema),
  names: z.array(z.string()),
  companyCountries: z.array(z.string()).nullable(),
});
export type AudienceOptions = z.output<typeof audienceOptionsSchema>;

function hasNoRepeats(platforms: readonly string[]) {
  return new Set(platforms).size === platforms.length;
}

const adPlatformsSchema = z.array(adPlatformSchema).max(3).refine(hasNoRepeats);

export const audienceInputSchema = z.object({
  name: z.string().trim().min(1).max(longestAudienceName),
  platforms: adPlatformsSchema.min(1),
  match: matchSchema,
  hasPermission: z.boolean(),
  hasGooglePermission: z.boolean(),
  companyCountries: chosenCountriesSchema.optional(),
});
export type AudienceInput = z.output<typeof audienceInputSchema>;

export const createAudienceSchema = audienceInputSchema.extend({
  requestId: z.uuid(),
  listId: z.uuid(),
});
export type CreateAudience = z.output<typeof createAudienceSchema>;

export const createdAudienceSchema = z.object({ id: z.uuid() });

export const estimateInputSchema = z.object({
  listId: z.uuid(),
  platforms: adPlatformsSchema,
  match: matchSchema,
  companyCountries: companyCountriesSchema.optional(),
  audienceId: z.uuid().optional(),
});
export type EstimateInput = z.output<typeof estimateInputSchema>;

export const nobodyReasons = [
  'no_emails',
  'no_emails_or_phones',
  'no_phones',
  'no_names',
  'found_details',
] as const;
export type NobodyReason = (typeof nobodyReasons)[number];

export const leftOutGroupSchema = z.object({
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  reason: z.enum(leftOutReasons),
  count,
});
export type LeftOutGroup = z.output<typeof leftOutGroupSchema>;

export const estimateSchema = z.object({
  leadCount: count,
  withNameAndCompany: count,
  withEmail: count,
  withPhone: count,
  platforms: z.array(
    z.object({
      platform: adPlatformSchema,
      upTo: count,
      about: count.nullable(),
      nobodyBecause: z.enum(nobodyReasons).nullable(),
      leftOut: z.array(leftOutGroupSchema),
    }),
  ),
  findEmails: z
    .object({ leadCount: count, maxCreditsEach: creditAmountSchema, columnId: z.uuid().nullable() })
    .nullable(),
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
