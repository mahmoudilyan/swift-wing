import type { LeadSelection } from '@swift-wing/shared';

export function exportLeads(listId: string, selection: LeadSelection) {
  const form = document.createElement('form');
  form.method = 'post';
  form.action = `/lists/${listId}/export`;
  const field = document.createElement('input');
  field.type = 'hidden';
  field.name = 'selection';
  field.value = JSON.stringify(selection);
  form.append(field);
  document.body.append(form);
  form.submit();
  form.remove();
}
