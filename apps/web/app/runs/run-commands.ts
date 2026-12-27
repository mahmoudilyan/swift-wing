import { raiseLimitSchema, retryRequestSchema, runRecordSchema } from '@swift-wing/shared';
import { z } from 'zod';

export const runCommandSchema = z.discriminatedUnion('intent', [
  z.object({ intent: z.enum(['pause', 'resume', 'end']) }),
  raiseLimitSchema.extend({ intent: z.literal('raise-limit') }),
  retryRequestSchema.extend({ intent: z.literal('retry') }),
]);

export type RunCommand = z.input<typeof runCommandSchema>;

export const runAnswerSchema = runRecordSchema;
