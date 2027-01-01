import { z } from 'zod';

export const toolCompanyPriceMicros = 50_000;
export const maximumToolCompanies = 1000;
export const maximumToolText = 60;

const count = z.number().int().min(0);

export const foundToolSchema = z.object({
  name: z.string(),
  slug: z.string(),
  companyCount: count,
});
export type FoundTool = z.output<typeof foundToolSchema>;

export function normaliseToolText(text: string) {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

export const toolTextSchema = z
  .string()
  .transform(normaliseToolText)
  .pipe(z.string().min(1).max(maximumToolText));

export const toolChoicesSchema = z.discriminatedUnion('status', [
  z.object({ status: z.enum(['counting', 'failed']) }),
  z.object({
    status: z.literal('done'),
    tools: z.array(foundToolSchema.pick({ name: true, companyCount: true })),
  }),
]);
export type ToolChoices = z.output<typeof toolChoicesSchema>;

export function findNamedTool(tools: readonly FoundTool[], name: string) {
  const wanted = normaliseToolText(name);
  return tools
    .filter((tool) => normaliseToolText(tool.name) === wanted)
    .toSorted((left, right) => right.companyCount - left.companyCount)
    .at(0);
}
