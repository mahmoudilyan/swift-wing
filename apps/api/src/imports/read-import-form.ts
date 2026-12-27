import { randomUUID } from 'node:crypto';
import { columnChoiceSchema, findColumnProblems, nameSchema } from '@swift-wing/shared';
import type { ColumnChoice } from '@swift-wing/shared';
import { z } from 'zod';

const previewFormSchema = z.object({ file: z.instanceof(File) });

const columnChoicesSchema = z
  .string()
  .transform((text, context): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'The columns are not valid JSON' });
      return z.NEVER;
    }
  })
  .pipe(z.array(columnChoiceSchema).min(1))
  .refine((columns) => new Set(columns.map(({ index }) => index)).size === columns.length)
  .refine((columns) => findColumnProblems(columns).size === 0)
  .transform((columns): ColumnChoice[] => columns.toSorted((a, b) => a.index - b.index));

const importFormSchema = previewFormSchema.extend({
  name: nameSchema,
  requestId: z.uuid().default(() => randomUUID()),
  columns: columnChoicesSchema,
});

export function readPreviewForm(form: FormData) {
  return previewFormSchema.parse(Object.fromEntries(form));
}

export function readImportForm(form: FormData) {
  return importFormSchema.parse(Object.fromEntries(form));
}
