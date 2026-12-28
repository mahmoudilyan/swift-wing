import { leadFields, workflowFieldLabels, workflowFieldSchema } from '@swift-wing/shared';
import type { FieldReference, WorkflowField, WorkflowOptions } from '@swift-wing/shared';
import type { SelectFieldOption } from '@swift-wing/ui';

type List = WorkflowOptions['lists'][number];

export const ruleFields: readonly WorkflowField[] = leadFields;

export function writeReference(reference: FieldReference) {
  return reference.kind === 'field' ? `field:${reference.field}` : `column:${reference.columnId}`;
}

export function readReference(text: string): FieldReference | null {
  const [kind = '', value = ''] = text.split(':');
  if (kind === 'column') {
    return { kind, columnId: value };
  }
  const field = workflowFieldSchema.safeParse(value);
  return field.success ? { kind: 'field', field: field.data } : null;
}

type ReferenceOptions = {
  fields: readonly WorkflowField[];
  list: List | undefined;
  chosen: FieldReference | null | undefined;
};

export function listReferences({ chosen, fields, list }: ReferenceOptions): SelectFieldOption[] {
  const options = [
    ...fields.map((field) => ({ value: `field:${field}`, label: workflowFieldLabels[field] })),
    ...(list?.columns ?? [])
      .filter(({ field }) => field === null)
      .map(({ id, name }) => ({ value: `column:${id}`, label: name })),
  ];
  const isMissing =
    chosen !== null &&
    chosen !== undefined &&
    !options.some(({ value }) => value === writeReference(chosen));
  return isMissing
    ? [...options, { value: writeReference(chosen), label: 'A deleted column' }]
    : options;
}
