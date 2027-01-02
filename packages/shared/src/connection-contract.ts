import { z } from 'zod';
import { accountStates, adPlatforms, platforms } from './workflow-context.ts';

export const platformSchema = z.enum(platforms);
export const adPlatformSchema = z.enum(adPlatforms);

const count = z.number().int().min(0);
const time = z.iso.datetime();

export const platformConnectionSchema = z.object({
  platform: platformSchema,
  state: z.enum(accountStates),
  connection: z
    .object({
      id: z.uuid(),
      accountName: z.string(),
      signedOutAt: time.nullable(),
      signInEndsAt: time.nullable(),
    })
    .nullable(),
  needsSignIn: z.boolean(),
  meetingsOf: z.enum(['organization', 'user']).nullable(),
  audienceCount: count,
  workflowCount: count,
  stoppedAt: time.nullable(),
});
export type PlatformConnection = z.output<typeof platformConnectionSchema>;

export const connectionsSchema = z.object({
  platforms: z.array(platformConnectionSchema).length(platforms.length),
});

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const returnAddress = new RegExp(
  `^/(?:ads(?:/${uuid}(?:/settings)?|/new(?:\\?list=${uuid})?)?|settings/(?:integrations|connected-accounts)|signals/(?:new/(?:page|form|tool|meeting)|${uuid})|workflows/${uuid})$`,
);
export const returnToSchema = z.string().regex(returnAddress);
export const startSignInSchema = z.object({ returnTo: returnToSchema });

export const startedSignInSchema = z.object({ signInId: z.uuid(), url: z.url() });

export const completeSignInSchema = z.object({
  platform: platformSchema,
  state: z.string().min(1).max(500),
  code: z.string().max(4000).optional(),
  error: z.string().max(500).optional(),
});

export type CompleteSignIn = z.output<typeof completeSignInSchema>;

export const completedSignInSchema = z.object({
  outcome: z.enum(['choose_account', 'connected', 'cancelled']),
  signInId: z.uuid(),
  returnTo: returnToSchema,
});
export type CompletedSignIn = z.output<typeof completedSignInSchema>;

export const unusableAccounts = [
  'view_only',
  'closed',
  'test',
  'manager',
  'terms_not_accepted',
] as const;

export const signInAccountsSchema = z.object({
  platform: adPlatformSchema,
  personName: z.string().nullable(),
  replacesAccount: z
    .object({
      id: z.string(),
      name: z.string(),
      audienceCount: count,
      stayingCount: count,
      leavingCount: count,
    })
    .nullable(),
  accounts: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      currency: z.string(),
      unusable: z.enum(unusableAccounts).nullable(),
    }),
  ),
});
export type SignInAccounts = z.output<typeof signInAccountsSchema>;

export const chooseAccountSchema = z.object({ accountId: z.string().min(1).max(200) });
export const chosenAccountSchema = z.object({ connectionId: z.uuid(), platform: platformSchema });

export const calendlySignatureHeader = 'calendly-webhook-signature';
export const maximumCalendlyBytes = 256 * 1024;
