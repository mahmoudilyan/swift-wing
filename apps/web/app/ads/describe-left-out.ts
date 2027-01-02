import { namePlatforms } from '@swift-wing/shared';
import type { AdPlatform, LeftOutGroup } from '@swift-wing/shared';
import { describeMoment } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount, formatNumber } from '../format-count.ts';

export type PlatformGroups = {
  platform: AdPlatform;
  groups: readonly LeftOutGroup[];
  countedAt?: string;
};
export type SharedGroups = Omit<PlatformGroups, 'platform'> & { platforms: AdPlatform[] };

function describeCountedAt(countedAt: string | undefined, moments: Moments | undefined) {
  return countedAt === undefined || moments === undefined
    ? countedAt
    : describeMoment(countedAt, moments);
}

export function joinSameGroups(
  counts: readonly PlatformGroups[],
  moments?: Moments,
): SharedGroups[] {
  const shared = new Map<string, SharedGroups>();
  for (const { platform, ...counted } of counts) {
    const key = JSON.stringify([describeCountedAt(counted.countedAt, moments), counted.groups]);
    const platforms = [...(shared.get(key)?.platforms ?? []), platform];
    shared.set(key, { ...counted, platforms });
  }
  return [...shared.values()];
}

export function describeLeftOutTitle(
  { groups, platforms }: Pick<SharedGroups, 'groups' | 'platforms'>,
  platformCount: number,
) {
  const leads = groups.reduce((total, { count }) => total + count, 0);
  const words = leads === 0 ? 'No leads' : formatCount(leads, 'lead');
  const place = platformCount > 1 ? ` at ${namePlatforms(platforms)}` : '';
  return `${words} ${leads === 1 ? 'is' : 'are'} left out${place}`;
}

export function describeMore(count: number) {
  return `and ${formatNumber(count)} more ${count === 1 ? 'group' : 'groups'}`;
}
