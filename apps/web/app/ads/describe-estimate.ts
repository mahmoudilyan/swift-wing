import { matchingDays, minimumPeople, platformLabels } from '@swift-wing/shared';
import type { AdPlatform, NobodyReason, PlatformCount } from '@swift-wing/shared';
import { formatNumber } from '../format-count.ts';

const nobodyWords: Record<NobodyReason, string> = {
  no_emails: 'Nobody, there are no emails',
  no_emails_or_phones: 'Nobody, there are no emails or phones',
  no_phones: 'Nobody, there are no phones',
  no_names: 'Nobody, there are no names with a company',
  found_details: 'Nobody, Swiftwing found these details',
};

export function describeWithDetails(count: number) {
  if (count === 0) {
    return 'None yet';
  }
  return count === 1 ? '1 lead has it' : `${formatNumber(count)} leads have them`;
}

export function describeReach(platforms: readonly PlatformCount[]) {
  const people = Math.max(0, ...platforms.map(({ upTo }) => upTo));
  return people === 0
    ? 'Nobody yet'
    : `Up to ${formatNumber(people)} ${people === 1 ? 'person' : 'people'}`;
}

export function describeMinimums(platforms: readonly AdPlatform[]) {
  const minimums = platforms.flatMap((platform) => {
    const minimum = minimumPeople[platform];
    return minimum === null
      ? []
      : [`${platformLabels[platform]} runs ads from ${minimum} people up.`];
  });
  return ['The platform decides who it recognises.', ...minimums].join(' ');
}

export function describePlatformReach(
  { about, nobodyBecause, upTo }: PlatformCount,
  leadCount: number,
) {
  if (upTo === 0) {
    return {
      value: nobodyBecause === null ? 'Nobody yet' : nobodyWords[nobodyBecause],
      share: 0,
    };
  }
  const matched = about === null ? '' : `, about ${formatNumber(about)} matched`;
  return {
    value: `Up to ${formatNumber(upTo)} of ${formatNumber(leadCount)}${matched}`,
    share: leadCount === 0 ? 0 : upTo / leadCount,
  };
}

export function describeEachReach(
  counts: readonly (PlatformCount & { platform: AdPlatform })[],
  leadCount: number,
) {
  return counts
    .map((count) => {
      const { value } = describePlatformReach(count, leadCount);
      return `${platformLabels[count.platform]}: ${value}.`;
    })
    .join(' ');
}

const slowestFirst: readonly AdPlatform[] = ['linkedin', 'google_ads', 'meta'];

export function describeWait(platforms: readonly AdPlatform[]) {
  const slowest = slowestFirst.find((platform) => platforms.includes(platform));
  return slowest === undefined
    ? 'No credits.'
    : `No credits. ${platformLabels[slowest]} takes up to ${matchingDays[slowest]} to match.`;
}
