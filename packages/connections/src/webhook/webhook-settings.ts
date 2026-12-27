import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';

export type WebhookSettings = { signingKey: string | undefined; allowsPrivate: boolean };

const environmentSchema = z.object({
  AUTOMATION_SIGNING_KEY: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === '' ? undefined : value))
    .pipe(z.string().min(32, 'Must have at least 32 characters').optional()),
  AUTOMATION_ALLOW_PRIVATE_WEBHOOKS: z.enum(['true', 'false', '']).default('false'),
});

export function readWebhookSettings(environment: NodeJS.ProcessEnv): WebhookSettings {
  const { AUTOMATION_ALLOW_PRIVATE_WEBHOOKS, AUTOMATION_SIGNING_KEY } = parseEnvironment(
    environmentSchema,
    environment,
  );
  return {
    signingKey: AUTOMATION_SIGNING_KEY,
    allowsPrivate: AUTOMATION_ALLOW_PRIVATE_WEBHOOKS === 'true',
  };
}
