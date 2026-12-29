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
  if (build?.status !== 'running') {
    return null;
  }
  const { addedCount, companies, requestedCount } = build;
  const progress = `${formatNumber(addedCount)} of ${formatNumber(requestedCount)}`;
  if (companies?.waiting) {
    return `Waiting for ${companies.waiting.platform ?? 'a website host'}, ${progress}`;
  }
  const added = companies === null ? 'people' : 'companies';
  return `Adding ${added}, ${progress}`;
}
