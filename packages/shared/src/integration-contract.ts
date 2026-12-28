import { z } from 'zod';
import { platforms } from './workflow-context.ts';

export const integrationDays = 7;

export const integrationNames = [...platforms, 'webhook'] as const;
export const integrationNameSchema = z.enum(integrationNames);
export type IntegrationName = z.output<typeof integrationNameSchema>;

const count = z.number().int().min(0);

export const integrationUseSchema = z.object({
  integration: integrationNameSchema,
  kind: z.enum(['audience', 'signal', 'workflow']),
  id: z.uuid(),
  name: z.string(),
});
export type IntegrationUse = z.output<typeof integrationUseSchema>;

export const integrationActivitySchema = z.object({
  integration: integrationNameSchema,
  sent: count,
  failed: count,
  lastSentAt: z.iso.datetime().nullable(),
});
export type IntegrationActivity = z.output<typeof integrationActivitySchema>;

export const integrationsSchema = z.object({
  uses: z.array(integrationUseSchema),
  activity: z.array(integrationActivitySchema),
  webhook: z.object({ setUp: z.boolean(), addressCount: count }),
});
export type Integrations = z.output<typeof integrationsSchema>;
