import { adCountryRules } from './ad-country-rules.ts';
import type { AdCountryRule } from './ad-country-rules.ts';
import type { TickKind } from './ad-ticks.ts';
import type { LeftOutGroup, PlatformCount, PlatformEstimate } from './audience-contract.ts';
import { findCountryLevel, leftOutReasons } from './decide-ad-lead.ts';
import type { LeftOutReason } from './decide-ad-lead.ts';
import { adPlatforms } from './workflow-context.ts';
import type { AdPlatform } from './workflow-context.ts';

export const leftOutWords: Record<LeftOutReason, string> = {
  do_not_contact: 'On do not contact',
  closed: "Can't be sent for now",
  no_agreement: 'No date when they agreed',
  found_details: 'Swiftwing found these details',
  no_details: 'No email or phone',
  not_confirmed: 'Needs your confirmation',
  same_person: 'Same person as another lead',
};

const notKnown = '~';

function compareCountries(left: string | null, right: string | null) {
  const [first, second] = [left ?? notKnown, right ?? notKnown];
  return Number(first > second) - Number(first < second);
}

export function sortLeftOut(groups: readonly LeftOutGroup[]): LeftOutGroup[] {
  return groups.toSorted(
    (left, right) =>
      right.count - left.count ||
      leftOutReasons.indexOf(left.reason) - leftOutReasons.indexOf(right.reason) ||
      compareCountries(left.country, right.country),
  );
}

export function listClosingCountries(
  companyCountries: readonly string[],
  chosen: readonly AdPlatform[],
  rules: readonly AdCountryRule[] = adCountryRules,
): string[] {
  const platforms = chosen.length === 0 ? adPlatforms : chosen;
  const closes = (country: string, platform: AdPlatform) =>
    findCountryLevel(country, platform, rules) === 'closed';
  const isClosed = platforms.every((platform) =>
    companyCountries.some((country) => closes(country, platform)),
  );
  return isClosed
    ? companyCountries.filter((country) => platforms.some((platform) => closes(country, platform)))
    : [];
}

export function listTickGaps(asked: readonly TickKind[]): TickKind[][] {
  const aboutPeople = asked.filter((kind) => kind !== 'google_first_party');
  return [
    ...(aboutPeople.length < asked.length ? [['google_first_party' as const]] : []),
    ...aboutPeople.map((kind) => [kind]),
    ...(aboutPeople.length > 1 ? [aboutPeople] : []),
  ];
}

export function findCount(
  { withoutTicks, ...withTicks }: PlatformEstimate,
  open: readonly TickKind[],
): PlatformCount {
  const missing = open.filter((kind) => withoutTicks.some((count) => count.missing.includes(kind)));
  const gap = missing.includes('google_first_party') ? ['google_first_party'] : missing;
  return (
    withoutTicks.find(
      (count) =>
        count.missing.length === gap.length && count.missing.every((kind) => gap.includes(kind)),
    ) ?? withTicks
  );
}
