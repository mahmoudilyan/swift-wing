import { z } from 'zod';
import { readDomain } from './lead-values.ts';
import { readPageKey } from './page-path.ts';

export const maximumSites = 20;
export const maximumCollectedEvents = 20;
export const maximumCollectBytes = 16 * 1024;
export const longestPath = 500;
export const longestTitle = 300;
export const longestReferrer = 500;
export const longestSiteDomain = 253;
export const longestSecondsOnPage = 3600;
export const maximumQuietPaths = 20;
export const maximumOfficeAddresses = 20;
export const maximumEventsPerMonth = 100_000;
export const siteKeyPattern = /^sw_[a-z0-9]{24}$/;

export const siteConsents = ['always', 'wait'] as const;
export const siteConsentSchema = z.enum(siteConsents);
export type SiteConsent = z.output<typeof siteConsentSchema>;

export const installSteps = ['page', 'code', 'load', 'visit'] as const;
export const installProblems = [
  'no_answer',
  'other_address',
  'code_missing',
  'code_twice',
  'other_key',
  'tag_manager',
  'script_blocked',
  'sending_blocked',
  'after_consent',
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
  host: z.string().nullable(),
  milliseconds: z.number().int().nonnegative().nullable(),
});
export type InstallCheck = z.output<typeof installCheckSchema>;

export const siteSchema = z.object({
  id: z.uuid(),
  domain: z.string(),
  publicKey: z.string(),
  consent: siteConsentSchema,
  readsForms: z.boolean(),
  quietPaths: z.array(z.string()),
  officeAddresses: z.array(z.string()),
  createdAt: z.iso.datetime(),
  firstVisitAt: z.iso.datetime().nullable(),
  lastVisitAt: z.iso.datetime().nullable(),
  check: installCheckSchema.nullable(),
  recentVisits: z.number().int().nonnegative(),
  isFull: z.boolean(),
  otherHosts: z.array(
    z.object({
      host: z.string(),
      count: z.number().int().positive(),
      lastSeenAt: z.iso.datetime(),
    }),
  ),
  signals: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type Site = z.output<typeof siteSchema>;

export const sitesSchema = z.object({
  isAdmin: z.boolean(),
  appUrl: z.string().nullable(),
  emailsFirstVisit: z.boolean(),
  sites: z.array(siteSchema),
});
export type Sites = z.output<typeof sitesSchema>;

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

export const quietPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .transform((text, context) => {
    const path = readPageKey(text.startsWith('/') ? text : `/${text}`);
    if (path === '/') {
      context.addIssue({ code: 'custom', message: 'This would leave out every page.' });
      return z.NEVER;
    }
    return path;
  });

const narrowestShared = 8;
export const officeAddressSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]))
  .refine((text) => Number(text.split('/')[1] ?? narrowestShared) >= narrowestShared);

const unique = (values: string[]) => [...new Set(values)];

export const changeSiteSchema = z.strictObject({
  consent: siteConsentSchema.optional(),
  readsForms: z.boolean().optional(),
  quietPaths: z.array(quietPathSchema).max(maximumQuietPaths).transform(unique).optional(),
  officeAddresses: z
    .array(officeAddressSchema)
    .max(maximumOfficeAddresses)
    .transform(unique)
    .optional(),
});
export type ChangeSite = z.output<typeof changeSiteSchema>;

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
  z.strictObject({
    id: visitorId,
    kind: z.literal('leave'),
    seconds: z.number().int().min(1).max(longestSecondsOnPage),
  }),
  z.strictObject({ id: visitorId, kind: z.literal('identify'), email: visitorEmail }),
]);
export type CollectedEvent = z.output<typeof collectedEventSchema>;

export const collectedMessageSchema = z.strictObject({
  key: z.string().regex(siteKeyPattern),
  visitor: visitorId,
  events: z.array(collectedEventSchema).min(1).max(maximumCollectedEvents),
});
export type CollectedMessage = z.output<typeof collectedMessageSchema>;
