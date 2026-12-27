import { z } from 'zod';

export const dataSourceModes = ['live', 'sample', 'off'] as const;

export const dataSourceStatusSchema = z.object({
  mode: z.enum(dataSourceModes),
  isSample: z.boolean(),
});

export type DataSourceStatus = z.output<typeof dataSourceStatusSchema>;
