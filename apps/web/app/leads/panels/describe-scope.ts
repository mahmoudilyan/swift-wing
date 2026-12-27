import { isEmptyLeadView } from '@swift-wing/shared';
import type { LeadSelection, LeadView } from '@swift-wing/shared';
import { formatCount } from '../../format-count.ts';
import { writeSelection } from '../selection.ts';
import type { Selection } from '../selection.ts';

export type Scope = 'all' | 'selected' | 'view' | 'failed';

type ScopeInput = {
  leadCount: number;
  matchCount: number;
  failedCount: number;
  selectedCount: number;
  view: LeadView;
};

const withKind = (count: number, kind: string) => {
  const [number = '', noun = ''] = formatCount(count, 'lead').split(' ');
  return `${number} ${kind} ${noun}`;
};

export function listScopes({
  failedCount,
  leadCount,
  matchCount,
  selectedCount,
  view,
}: ScopeInput): { value: Scope; label: string }[] {
  const isNarrowed = !isEmptyLeadView({ ...view, sort: null });
  const all = { value: 'all' as const, label: `All ${formatCount(leadCount, 'lead')}` };
  return [
    all,
    ...(selectedCount > 0
      ? [{ value: 'selected' as const, label: withKind(selectedCount, 'selected') }]
      : []),
    ...(isNarrowed
      ? [{ value: 'view' as const, label: `${formatCount(matchCount, 'lead')} in this view` }]
      : []),
    ...(failedCount > 0
      ? [{ value: 'failed' as const, label: withKind(failedCount, 'failed') }]
      : []),
  ];
}

export function writeScope(scope: Scope, selection: Selection, view: LeadView): LeadSelection {
  switch (scope) {
    case 'selected':
      return writeSelection(selection);
    case 'view':
      return { kind: 'view', view, exceptRowIds: [] };
    case 'all':
    case 'failed':
      return { kind: scope };
  }
}
