import { z } from 'zod';

export const workflowProblemSchema = z.object({
  stepId: z.uuid().nullable(),
  field: z.string(),
  blocks: z.enum(['save', 'use']),
  message: z.string(),
});
