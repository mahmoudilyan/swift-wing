import { matchingDays, minimumPeople, platformLabels } from '@swift-wing/shared';
import type { AdPlatform, Estimate, NobodyReason } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../format-count.ts';

type PlatformEstimate = Estimate['platforms'][number];

const nobodyWords: Record<NobodyReason, string> = {
  no_emails: 'Nobody, there are no emails',
  no_emails_or_phones: 'Nobody, there are no emails or phones',
  no_phones: 'Nobody, there are no phones',
  no_names: 'Nobody, there are no names with a company',
  found_details: 'Nobody, Google only takes details people gave you',
};

export function describeWithDetails(count: number) {
  if (count === 0) {
    return 'None yet';
  }
  return count === 1 ? '1 lead has it' : `${formatNumber(count)} leads have them`;
}

export function describeReach(platforms: readonly PlatformEstimate[]) {
  const people = platforms.map(({ about, upTo }) => ({
    count: about ?? upTo,
    isAbout: about !== null,
  }));
  const largest = people.toSorted((left, right) => right.count - left.count)[0];
  if (largest === undefined || largest.count === 0) {
    return 'Nobody yet';
  }
  const noun = largest.count === 1 ? 'person' : 'people';
  return `${largest.isAbout ? 'About' : 'Up to'} ${formatNumber(largest.count)} ${noun}`;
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
  { about, nobodyBecause, upTo }: PlatformEstimate,
  leadCount: number,
) {
  if (upTo === 0) {
    return {
      value: nobodyBecause === null ? 'Nobody yet' : nobodyWords[nobodyBecause],
      share: 0,
    };
  }
  const count = about ?? upTo;
  return {
    value: `${about === null ? 'Up to' : 'About'} ${formatNumber(count)} of ${formatNumber(leadCount)}`,
    share: leadCount === 0 ? 0 : count / leadCount,
  };
}

export function describeEmailAdvice({ findEmails, leadCount, platforms, withEmail }: Estimate) {
  if (findEmails === null) {
    return undefined;
  }
  const price = `costs up to ${formatCount(findEmails.maxCreditsEach, 'credit')} a lead.`;
  const meta = platforms.find(({ platform }) => platform === 'meta');
  const matched = Math.min(leadCount, meta?.upTo ?? withEmail);
  return withEmail === 0
    ? `With work emails, Meta could match this list too. Finding them ${price}`
    : `Meta can match ${formatNumber(matched)} of these leads. Finding more work emails ${price}`;
}

export function buildEmailAddress(listId: string, columnId: string | null) {
  return columnId === null
    ? `/lists/${listId}/add-column`
    : `/lists/${listId}/run/${columnId}?scope=all`;
}

const slowestFirst: readonly AdPlatform[] = ['linkedin', 'google_ads', 'meta'];

export function describeWait(platforms: readonly AdPlatform[]) {
  const slowest = slowestFirst.find((platform) => platforms.includes(platform));
  return slowest === undefined
    ? 'No credits.'
    : `No credits. ${platformLabels[slowest]} takes up to ${matchingDays[slowest]} to match.`;
}
