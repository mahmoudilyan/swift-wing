import { isEmptyLeadView } from '@swift-wing/shared';
import type { ListHead } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../format-count.ts';
import type { ListState } from './store/list-state.ts';

export function describeCount({ head, matchCount, view }: ListState) {
  const { leadCount } = head;
  if (leadCount === 0) {
    return 'No leads';
  }
  const isNarrowed = !isEmptyLeadView({ ...view, sort: null });
  const all = formatCount(leadCount, 'lead');
  return isNarrowed ? `${formatNumber(matchCount)} of ${all}` : all;
}

export function describeBuild({ build }: Pick<ListHead, 'build'>) {
  return build?.status === 'running'
    ? `Adding people, ${formatNumber(build.addedCount)} of ${formatNumber(build.requestedCount)}`
    : null;
}
