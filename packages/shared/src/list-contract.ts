import { z } from 'zod';
import { leadFieldSchema } from './lead-fields.ts';
import { nameSchema } from './sheet-contract.ts';

export const listSources = ['csv', 'people_search', 'leads'] as const;
export const listSourceSchema = z.enum(listSources);
export type ListSource = z.output<typeof listSourceSchema>;

export const columnTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('field'), field: leadFieldSchema }),
  z.object({ kind: z.literal('name_part'), part: z.enum(['first', 'last']) }),
  z.object({ kind: z.literal('column'), columnId: z.uuid() }),
  z.object({ kind: z.literal('new'), name: nameSchema }),
]);
export type ColumnTarget = z.output<typeof columnTargetSchema>;

export const foundPersonSchema = z.object({
  name: z.string(),
  jobTitle: z.string(),
  company: z.string(),
  linkedinUrl: z.string(),
  industry: z.string(),
  companySize: z.number().nullable(),
});
export type FoundPerson = z.output<typeof foundPersonSchema>;

export const searchAdviceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['rule', 'group']), id: z.string(), countWithout: z.number() }),
  z.object({ kind: z.enum(['none', 'only_rule']) }),
]);
export type SearchAdvice = z.output<typeof searchAdviceSchema>;
