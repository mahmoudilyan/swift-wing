import { z } from 'zod';

export const maximumFileSize = 25 * 1024 * 1024;
export const maximumNameLength = 200;
export const pageSize = 100;

export const nameSchema = z.string().trim().min(1).max(maximumNameLength);

export const sheetPageSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  columns: z.array(z.object({ id: z.uuid(), key: z.number(), name: z.string() })),
  rows: z.array(z.object({ id: z.uuid(), values: z.record(z.string(), z.string()) })),
  rowCount: z.number(),
});

export const errorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  count: z.number().int().optional(),
  ruleId: z.string().nullable().optional(),
});
