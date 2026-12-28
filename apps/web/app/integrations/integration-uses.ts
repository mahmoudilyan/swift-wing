import type { IntegrationUse } from '@swift-wing/shared';
import { formatCount } from '../format-count.ts';

type Kind = IntegrationUse['kind'];

export const useKindLabels: Record<Kind, string> = {
  audience: 'Audience',
  signal: 'Signal',
  workflow: 'Workflow',
};

const useAddresses: Record<Kind, string> = {
  audience: '/ads',
  signal: '/signals',
  workflow: '/workflows',
};

export function findUseAddress({ id, kind }: IntegrationUse) {
  return `${useAddresses[kind]}/${id}`;
}

export function countUses(uses: readonly IntegrationUse[]) {
  const kinds: Kind[] = ['audience', 'workflow', 'signal'];
  return kinds
    .map((kind) => ({ kind, count: uses.filter((use) => use.kind === kind).length }))
    .filter(({ count }) => count > 0)
    .map(({ count, kind }) => formatCount(count, kind))
    .join(' and ');
}

export function describeUses(uses: readonly IntegrationUse[]) {
  return uses.length === 0 ? 'Not used yet' : `Used by ${countUses(uses)}`;
}
