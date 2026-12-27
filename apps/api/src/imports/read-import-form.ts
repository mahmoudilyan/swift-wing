import { randomUUID } from 'node:crypto';
import {
  columnChoiceSchema,
  findColumnProblems,
  importColumnSchema,
  nameSchema,
} from '@swift-wing/shared';
import type { ColumnChoice } from '@swift-wing/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../http-error.ts';
import { readCsv } from './read-csv.ts';

const previewFormSchema = z.object({ file: z.instanceof(File) });

const jsonSchema = z.string().transform((text, context): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({ code: 'custom', message: 'The columns are not valid JSON' });
    return z.NEVER;
  }
});

function hasDistinctIndexes(columns: readonly { index: number }[]) {
  return new Set(columns.map(({ index }) => index)).size === columns.length;
}

const columnChoicesSchema = jsonSchema
  .pipe(z.array(columnChoiceSchema).min(1))
  .refine(hasDistinctIndexes)
  .refine((columns) => findColumnProblems(columns).size === 0)
  .transform((columns): ColumnChoice[] => columns.toSorted((a, b) => a.index - b.index));

const importFormSchema = previewFormSchema.extend({
  name: nameSchema,
  requestId: z.uuid().default(() => randomUUID()),
  columns: columnChoicesSchema,
});

const givenId = z.uuid().toLowerCase();

const leadImportSchema = previewFormSchema.extend({
  requestId: givenId,
  columns: jsonSchema
    .pipe(z.array(importColumnSchema).min(1))
    .refine(hasDistinctIndexes)
    .transform((columns) => columns.toSorted((a, b) => a.index - b.index)),
});

const leadImportFormSchema = z.union([
  leadImportSchema.extend({ name: nameSchema, listId: z.undefined().optional() }),
  leadImportSchema.extend({ name: z.undefined().optional(), listId: givenId }),
]);

export function readLeadImportForm(form: FormData) {
  const { name, listId, ...request } = leadImportFormSchema.parse(Object.fromEntries(form));
  return { ...request, destination: listId === undefined ? { name } : { listId } };
}

export async function readForm(request: FastifyRequest) {
  if (!request.isMultipart()) {
    throw new HttpError(415, 'Send the file as form data.');
  }
  return request.formData();
}

export async function readFile(file: File) {
  return readCsv(new Uint8Array(await file.arrayBuffer()));
}

export function readPreviewForm(form: FormData) {
  return previewFormSchema.parse(Object.fromEntries(form));
}

export function readImportForm(form: FormData) {
  return importFormSchema.parse(Object.fromEntries(form));
}
