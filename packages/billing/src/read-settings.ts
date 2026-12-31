import { parseEnvironment, roundCreditsDown, withoutEndSlashes } from '@swift-wing/shared';
import { z } from 'zod';
import type { Plans } from './plans.ts';
import { plansTextSchema } from './plans.ts';

const filled = (text: string | undefined) => (text === '' ? undefined : text);
const text = z.string().optional().transform(filled);

const appUrlSchema = z.url({ protocol: /^https?$/ }).refine((address) => {
  const { hostname, protocol } = new URL(address);
  return protocol === 'https:' || ['127.0.0.1', '[::1]', 'localhost'].includes(hostname);
}, 'Use https, except for localhost');

const sharedSchema = z.object({
  APP_URL: text.pipe(appUrlSchema.optional()),
  EMAIL_FROM: text,
  SMTP_URL: text.pipe(z.url({ protocol: /^smtps?$/ }).optional()),
});

const stripeSchema = z.object({
  STRIPE_SECRET_KEY: z.string().regex(/^(rk|sk)_/, 'It starts with rk_ or sk_'),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_'),
  STRIPE_PORTAL_CONFIGURATION: z.string().startsWith('bpc_'),
  STRIPE_PLANS: plansTextSchema,
});

const taxSchema = z.object({ STRIPE_AUTOMATIC_TAX: z.enum(['true', 'false']).default('false') });

type StripeName = keyof z.output<typeof stripeSchema>;

export type BillingSettings = {
  appUrl: string;
  isTaxOn: boolean;
  plans: Plans;
  portalConfiguration: string;
  secretKey: string;
  webhookSecret: string;
};

export type EmailSettings = { appUrl: string; from: string; url: string };

export type WorkerBillingSettings = {
  appUrl: string | undefined;
  billing: Pick<BillingSettings, 'plans' | 'secretKey'> | null;
  clerkSecretKey: string | undefined;
  email: EmailSettings | null;
};

function hasAll(environment: NodeJS.ProcessEnv, names: readonly string[]) {
  const missing = names.filter((name) => filled(environment[name]) === undefined);
  if (missing.length > 0 && missing.length < names.length) {
    throw new Error(
      `Invalid environment\n${names.join(', ')} belong together. Missing: ${missing.join(', ')}`,
    );
  }
  return missing.length === 0;
}

function readShared(environment: NodeJS.ProcessEnv, stripeNames: readonly StripeName[]) {
  const hasStripe = hasAll(environment, stripeNames);
  const hasEmail = hasAll(environment, ['SMTP_URL', 'EMAIL_FROM']);
  const { APP_URL, EMAIL_FROM, SMTP_URL } = parseEnvironment(sharedSchema, environment);
  if (APP_URL === undefined && (hasStripe || hasEmail)) {
    throw new Error('Invalid environment\nAPP_URL is needed for payments and emails');
  }
  const appUrl = APP_URL === undefined ? undefined : withoutEndSlashes(APP_URL);
  const email =
    appUrl === undefined || EMAIL_FROM === undefined || SMTP_URL === undefined
      ? null
      : { appUrl, from: EMAIL_FROM, url: SMTP_URL };
  return { appUrl, email, hasStripe };
}

function refuseLargeAllowance({ plans }: Plans, monthlyAllowanceMicros: number | null) {
  const [smallest] = plans.filter(({ retired }) => !retired);
  if (smallest === undefined) {
    throw new Error('Invalid environment\nSTRIPE_PLANS needs a plan that is not retired');
  }
  const count = new Intl.NumberFormat('en-US');
  if (monthlyAllowanceMicros === null) {
    throw new Error(
      `DEFAULT_MONTHLY_ALLOWANCE_MICROS is missing. With paid plans it must give fewer free credits than the ${smallest.name} plan (${count.format(smallest.monthlyCredits)}).`,
    );
  }
  const free = roundCreditsDown(monthlyAllowanceMicros);
  if (free >= smallest.monthlyCredits) {
    throw new Error(
      `DEFAULT_MONTHLY_ALLOWANCE_MICROS gives ${count.format(free)} free credits, which is not less than the ${smallest.name} plan (${count.format(smallest.monthlyCredits)}).`,
    );
  }
}

const apiNames = [
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_PORTAL_CONFIGURATION',
  'STRIPE_PLANS',
] as const satisfies readonly StripeName[];

export function readBillingSettings(
  environment: NodeJS.ProcessEnv,
  monthlyAllowanceMicros: number | null,
): { billing: BillingSettings | null; isEmailSetUp: boolean } {
  const { appUrl, email, hasStripe } = readShared(environment, apiNames);
  if (!hasStripe || appUrl === undefined) {
    return { billing: null, isEmailSetUp: email !== null };
  }
  const stripe = parseEnvironment(stripeSchema, environment);
  const { STRIPE_AUTOMATIC_TAX } = parseEnvironment(taxSchema, environment);
  refuseLargeAllowance(stripe.STRIPE_PLANS, monthlyAllowanceMicros);
  return {
    billing: {
      appUrl,
      isTaxOn: STRIPE_AUTOMATIC_TAX === 'true',
      plans: stripe.STRIPE_PLANS,
      portalConfiguration: stripe.STRIPE_PORTAL_CONFIGURATION,
      secretKey: stripe.STRIPE_SECRET_KEY,
      webhookSecret: stripe.STRIPE_WEBHOOK_SECRET,
    },
    isEmailSetUp: email !== null,
  };
}

const workerNames = ['STRIPE_SECRET_KEY', 'STRIPE_PLANS'] as const satisfies readonly StripeName[];
const workerSchema = stripeSchema.pick({ STRIPE_SECRET_KEY: true, STRIPE_PLANS: true });
const clerkSchema = z.object({
  CLERK_SECRET_KEY: text.pipe(z.string().startsWith('sk_').optional()),
});

export function readWorkerBillingSettings(environment: NodeJS.ProcessEnv): WorkerBillingSettings {
  const { appUrl, email, hasStripe } = readShared(environment, workerNames);
  const { CLERK_SECRET_KEY: clerkSecretKey } = parseEnvironment(clerkSchema, environment);
  if (email !== null && clerkSecretKey === undefined) {
    throw new Error('Invalid environment\nCLERK_SECRET_KEY is needed to send emails');
  }
  if (!hasStripe) {
    return { appUrl, billing: null, clerkSecretKey, email };
  }
  const { STRIPE_PLANS: plans, STRIPE_SECRET_KEY: secretKey } = parseEnvironment(
    workerSchema,
    environment,
  );
  return { appUrl, billing: { plans, secretKey }, clerkSecretKey, email };
}
