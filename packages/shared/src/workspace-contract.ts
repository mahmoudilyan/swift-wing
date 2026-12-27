import { z } from 'zod';

const creditCount = z.number().int().min(0);

export const workspaceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  plan: z.object({ name: z.string() }).nullable(),
  credits: z.object({
    monthly: creditCount.nullable(),
    total: creditCount.nullable(),
    left: creditCount.nullable(),
    used: creditCount,
    renewsOn: z.iso.date(),
  }),
  hasActiveRun: z.boolean(),
  canBuyCredits: z.boolean(),
  accountProblem: z.string().nullable(),
});

export type WorkspaceSummary = z.output<typeof workspaceSummarySchema>;
