import { workflowFieldLabels, workflowFields } from '@swift-wing/shared';
import type { WorkflowOptions } from '@swift-wing/shared';

export type MessageField = { key: string; label: string };

const slot = /\{\{([^{}]+)\}\}/gu;

export function listMessageFields(
  list: WorkflowOptions['lists'][number] | undefined,
): MessageField[] {
  const columns = (list?.columns ?? []).filter(({ field }) => field === null);
  return workflowFields
    .map((field): { key: string; name: string } => ({
      key: field,
      name: workflowFieldLabels[field],
    }))
    .concat(
      columns.map(({ id, name }) => ({ key: `column:${id}`, name: name.replaceAll(/[{}]/gu, '') })),
    )
    .map(({ key, name }, index, all) => {
      const earlier = all.slice(0, index).filter((field) => field.name === name).length;
      return { key, label: earlier === 0 ? name : `${name} ${earlier + 1}` };
    });
}

export function writeSlot(text: string) {
  return `{{${text}}}`;
}

export function showMessage(message: string, fields: readonly MessageField[]) {
  return message.replace(slot, (whole, key: string) => {
    const label = fields.find((field) => field.key === key)?.label;
    return label === undefined ? whole : writeSlot(label);
  });
}

export function storeMessage(text: string, fields: readonly MessageField[]) {
  return text.replace(slot, (whole, label: string) => {
    const key = fields.find((field) => field.label === label)?.key;
    return key === undefined ? whole : writeSlot(key);
  });
}
