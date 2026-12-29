import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';

export const deployFolder = join(import.meta.dirname, '../../deploy');
export const composeText = readFileSync(join(deployFolder, 'compose.yaml'), 'utf8');
export const exampleText = readFileSync(join(deployFolder, '.env.example'), 'utf8');

export const exampleSettings: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(parseEnv(exampleText.replaceAll(/^# /gm, ''))).map(([name, value]) => [
      name,
      value === undefined || value === '' ? 'example' : value,
    ]),
  ),
  CLERK_PUBLISHABLE_KEY: 'pk_live_example',
  CLERK_SECRET_KEY: 'sk_live_example',
  CONNECTION_KEY: Buffer.alloc(32).toString('base64'),
  CONNECTION_KEY_PREVIOUS: Buffer.alloc(32, 1).toString('base64'),
  AUTOMATION_SIGNING_KEY: 'example'.repeat(5),
  DOMAIN: 'swiftwing.example',
  EMAIL_FROM: 'Swiftwing <hello@swiftwing.example>',
  PRIVACY_URL: 'https://swiftwing.example/privacy',
  SMTP_URL: 'smtp://user:password@mail.example:587',
  STRIPE_PLANS: JSON.stringify({
    plans: [
      {
        key: 'basic',
        name: 'Basic',
        monthlyCredits: 5000,
        priceId: 'price_1',
        creditPriceId: 'price_2',
      },
    ],
    creditPriceWithoutPlanId: null,
  }),
  STRIPE_PORTAL_CONFIGURATION: 'bpc_example',
  STRIPE_SECRET_KEY: 'rk_live_example',
  STRIPE_WEBHOOK_SECRET: 'whsec_example',
  SWIFTWING_VERSION: 'example',
  TERMS_URL: 'https://swiftwing.example/terms',
};

const serviceSchema = z.object({
  build: z.object({ args: z.record(z.string(), z.string()).optional() }).optional(),
  environment: z.record(z.string(), z.string().nullable()).default({}),
  image: z.string(),
  networks: z.record(z.string(), z.unknown()),
  ports: z.array(z.object({ protocol: z.string(), published: z.string() })).default([]),
  stop_grace_period: z.string().default('10s'),
  stop_signal: z.string().optional(),
  volumes: z.array(z.object({ source: z.string().optional() })).default([]),
});

const composeSchema = z.object({
  networks: z.record(z.string(), z.object({ internal: z.boolean().default(false) })),
  services: z.record(z.string(), serviceSchema),
});

export function resolveCompose(settings: Record<string, string>) {
  const { stderr, stdout } = spawnSync(
    'docker',
    ['compose', '--file', 'compose.yaml', '--profile', '*', 'config', '--format', 'json'],
    {
      cwd: deployFolder,
      encoding: 'utf8',
      env: { PATH: process.env['PATH'], COMPOSE_DISABLE_ENV_FILE: 'true', ...settings },
    },
  );
  return {
    problem: stderr,
    compose: stdout === '' ? null : composeSchema.parse(JSON.parse(stdout)),
  };
}

export function openCompose() {
  const { compose, problem } = resolveCompose(exampleSettings);
  if (compose === null) {
    throw new Error(problem);
  }
  return compose;
}
