import { readReference } from './evaluate-rules.ts';
import type { LeadFacts } from './evaluate-rules.ts';
import { workflowFieldSchema } from './workflow-definition.ts';
import type { WorkflowStep } from './workflow-definition.ts';

type Mapping = Extract<WorkflowStep, { type: 'send_to_hubspot' }>['mapping'];

export function fillMapping(mapping: Mapping, facts: LeadFacts): Record<string, string> {
  const filled = mapping.flatMap(({ property, source, fixed }): [string, string][] => {
    const found = source === null ? '' : readReference(source, facts);
    const value = found === '' ? (fixed ?? '') : found;
    return value === '' ? [] : [[property, value]];
  });
  const email = facts.fields.work_email ?? '';
  return { ...(email === '' ? {} : { email }), ...Object.fromEntries(filled) };
}

export function fillMessage(
  message: string,
  facts: LeadFacts,
  write: (value: string) => string = (value) => value,
): string {
  return message
    .replace(
      /\{\{(?:column:([\da-f-]{36})|([a-z_]+))\}\}/gi,
      (slot, columnId?: string, key?: string) => {
        const field = workflowFieldSchema.safeParse(key?.toLowerCase());
        if (columnId !== undefined) {
          return write(readReference({ kind: 'column', columnId: columnId.toLowerCase() }, facts));
        }
        return field.success
          ? write(readReference({ kind: 'field', field: field.data }, facts))
          : slot;
      },
    )
    .replace(/[^\S\n]{2,}/g, ' ')
    .trim();
}
