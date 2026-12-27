import { z } from 'zod';
import { workflowProblemSchema } from './workflow-problem.ts';

export const maximumFileSize = 25 * 1024 * 1024;
export const maximumNameLength = 200;
export const pageSize = 100;

export const nameSchema = z.string().trim().min(1).max(maximumNameLength);

export const columnChoiceSchema = z.object({
  index: z.number().int().min(0),
  name: z.string().trim(),
});

export const createdSheetSchema = z.object({ id: z.uuid() });

export const sheetListSchema = z.array(
  z.object({
    id: z.uuid(),
    name: z.string(),
    rowCount: z.number(),
  }),
);

export const sheetPageSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  columns: z.array(z.object({ id: z.uuid(), key: z.number(), name: z.string() })),
  rows: z.array(z.object({ id: z.uuid(), values: z.record(z.string(), z.string()) })),
  rowCount: z.number(),
});

export const importPreviewSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(
    z.object({
      lineNumber: z.number(),
      values: z.array(z.string()),
      reason: z.string().nullable(),
    }),
  ),
  importableCount: z.number(),
  rejectedCount: z.number(),
});

export const importPageSchema = z.object({
  sheetName: z.string(),
  fileName: z.string(),
  importedCount: z.number(),
  rejectedCount: z.number(),
  rejections: z.array(z.object({ lineNumber: z.number(), reason: z.string() })),
});

export const errorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
  count: z.number().int().optional(),
  ruleId: z.string().nullable().optional(),
  problems: z.array(workflowProblemSchema).optional(),
});

export type ColumnChoice = z.output<typeof columnChoiceSchema>;
export type ImportPreview = z.output<typeof importPreviewSchema>;
