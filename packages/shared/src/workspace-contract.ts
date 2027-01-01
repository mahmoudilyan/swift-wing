import { z } from 'zod';
import { creditAmountSchema } from './credits.ts';

export const buyingBlocks = ['not_set_up', 'not_admin', 'no_limit', 'unavailable'] as const;

export const workspaceSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  plan: z.object({ name: z.string() }).nullable(),
  credits: z.object({
    monthly: creditAmountSchema.nullable(),
    total: creditAmountSchema.nullable(),
    left: creditAmountSchema.nullable(),
    used: creditAmountSchema,
    next: creditAmountSchema.nullable(),
    renewsOn: z.iso.date(),
  }),
  hasActiveRun: z.boolean(),
  canBuyCredits: z.boolean(),
  buyingBlock: z.enum(buyingBlocks).nullable(),
  accountProblem: z.string().nullable(),
});

export type WorkspaceSummary = z.output<typeof workspaceSummarySchema>;

export type BuyingBlock = (typeof buyingBlocks)[number];
