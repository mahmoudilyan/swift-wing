import { z } from 'zod';
import { readDomain } from './lead-values.ts';

export const maximumSites = 20;
export const maximumCollectedEvents = 20;
export const maximumCollectBytes = 16 * 1024;
export const longestPath = 500;
export const longestTitle = 300;
export const longestReferrer = 500;
export const longestSiteDomain = 253;
export const siteKeyPattern = /^sw_[a-z0-9]{24}$/;

export const siteConsents = ['always', 'wait'] as const;
export const siteConsentSchema = z.enum(siteConsents);
export type SiteConsent = z.output<typeof siteConsentSchema>;

export const installSteps = ['page', 'code', 'visit'] as const;
export const installProblems = [
  'no_answer',
  'code_missing',
  'code_twice',
  'other_key',
  'tag_manager',
  'no_visit',
] as const;
export type InstallStep = (typeof installSteps)[number];
export type InstallProblem = (typeof installProblems)[number];

export const installCheckSchema = z.object({
  checkedAt: z.iso.datetime(),
  steps: z.array(
    z.object({
      step: z.enum(installSteps),
      state: z.enum(['passed', 'failed', 'waiting', 'skipped']),
      problem: z.enum(installProblems).nullable(),
    }),
  ),
});
export type InstallCheck = z.output<typeof installCheckSchema>;

export const siteSchema = z.object({
  id: z.uuid(),
  domain: z.string(),
  publicKey: z.string(),
  consent: siteConsentSchema,
  createdAt: z.iso.datetime(),
  firstVisitAt: z.iso.datetime().nullable(),
  lastVisitAt: z.iso.datetime().nullable(),
  check: installCheckSchema.nullable(),
});
export type Site = z.output<typeof siteSchema>;

export const createSiteSchema = z.object({
  domain: z
    .string()
    .trim()
    .max(2000)
    .transform((value, context) => {
      const domain = readDomain(value);
      if (domain === undefined || domain.length > longestSiteDomain) {
        context.addIssue({ code: 'custom', message: 'Enter an address such as example.com.' });
        return z.NEVER;
      }
      return domain;
    }),
  consent: siteConsentSchema.default('always'),
});
export type CreateSite = z.output<typeof createSiteSchema>;

export const changeSiteSchema = z.object({ consent: siteConsentSchema });

const visitorText = (longest: number) =>
  z
    .string()
    .max(longest)
    .refine((text) => !text.includes('\0'));
const visitorId = z.uuid().toLowerCase();
const visitorEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));
const pathSchema = visitorText(longestPath).startsWith('/');

export const collectedEventSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    id: visitorId,
    kind: z.literal('page'),
    path: pathSchema,
    title: visitorText(longestTitle),
    referrer: visitorText(longestReferrer),
    at: z.iso.datetime(),
  }),
  z.strictObject({
    id: visitorId,
    kind: z.literal('form'),
    path: pathSchema,
    email: visitorEmail,
    name: visitorText(200).optional(),
    company: visitorText(200).optional(),
  }),
  z
    .strictObject({
      id: visitorId,
      kind: z.literal('identify'),
      email: visitorEmail.optional(),
      token: z
        .string()
        .regex(/^[\w-]{16,64}$/)
        .optional(),
    })
    .refine(({ email, token }) => email !== undefined || token !== undefined),
]);
export type CollectedEvent = z.output<typeof collectedEventSchema>;

export const collectedMessageSchema = z.strictObject({
  key: z.string().regex(siteKeyPattern),
  visitor: visitorId,
  events: z.array(collectedEventSchema).min(1).max(maximumCollectedEvents),
});
export type CollectedMessage = z.output<typeof collectedMessageSchema>;
