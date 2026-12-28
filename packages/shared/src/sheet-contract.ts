import { z } from 'zod';
import { workflowProblemSchema } from './workflow-problem.ts';

export const maximumFileSize = 25 * 1024 * 1024;
export const maximumNameLength = 200;
export const pageSize = 100;

export const nameSchema = z.string().trim().min(1).max(maximumNameLength);

export const errorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  count: z.number().int().optional(),
  field: z.string().optional(),
  returnTo: z.string().optional(),
  ruleId: z.string().nullable().optional(),
  problems: z.array(workflowProblemSchema).optional(),
});
