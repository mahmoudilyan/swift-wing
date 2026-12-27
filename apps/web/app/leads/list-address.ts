import { emptyLeadView, readLeadView, writeLeadView } from '@swift-wing/shared';
import type { LeadView } from '@swift-wing/shared';

export function readView(parameters: URLSearchParams): LeadView {
  return readLeadView(parameters).data ?? emptyLeadView;
}

export function writeQuery(view: LeadView, extra: Readonly<Record<string, string>> = {}) {
  const query = new URLSearchParams([...writeLeadView(view), ...Object.entries(extra)]).toString();
  return query === '' ? '' : `?${query}`;
}

export function isSameView(first: LeadView, second: LeadView) {
  return writeQuery(first) === writeQuery(second);
}
