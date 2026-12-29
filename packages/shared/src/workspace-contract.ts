import { z } from 'zod';

const creditCount = z.number().int().min(0);

export const buyingBlocks = ['not_set_up', 'not_admin', 'no_limit', 'unavailable'] as const;

export const workspaceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  plan: z.object({ name: z.string() }).nullable(),
  credits: z.object({
    monthly: creditCount.nullable(),
    total: creditCount.nullable(),
    left: creditCount.nullable(),
    used: creditCount,
    next: creditCount.nullable(),
    renewsOn: z.iso.date(),
  }),
  isAdmin: z.boolean(),
  hasActiveRun: z.boolean(),
  canBuyCredits: z.boolean(),
  buyingBlock: z.enum(buyingBlocks).nullable(),
  accountProblem: z.string().nullable(),
});

export type WorkspaceSummary = z.output<typeof workspaceSummarySchema>;

export type BuyingBlock = (typeof buyingBlocks)[number];
