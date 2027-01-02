import type { AdLevel } from './ad-country-rules.ts';
import type { AudienceMatch } from './audience-contract.ts';
import { listPlatformWays } from './decide-ad-lead.ts';
import { platformLabels } from './workflow-context.ts';
import type { AdPlatform } from './workflow-context.ts';

export const tickKinds = ['agreement', 'us_notice', 'google_first_party'] as const;
export type TickKind = (typeof tickKinds)[number];

export type StoredTick = {
  kind: string;
  answers: readonly string[];
  platforms: readonly string[];
  matchedBy: readonly string[];
};
export type GivenTicks = {
  answers: ReadonlySet<string>;
  hasUsNotice: boolean;
  hasGoogleTick: boolean;
};
export type AskedPerson = { level: AdLevel; answers: readonly string[] };
export type TickNeed = {
  kind: TickKind;
  needed: number;
  leftOut: number;
  kept: number;
  otherAnswers: number;
  otherKept: number;
};

export function listTickPlatforms(kind: TickKind, platforms: readonly AdPlatform[]) {
  return platforms.filter((platform) => kind !== 'google_first_party' || platform === 'google_ads');
}

export function listUsedWays(platforms: readonly AdPlatform[], match: AudienceMatch) {
  const used = platforms.flatMap((platform) => listPlatformWays(platform, match));
  return (['name', 'email', 'phone'] as const).filter((way) => used.includes(way));
}

export function coversPlatform(
  { matchedBy, platforms }: Pick<StoredTick, 'matchedBy' | 'platforms'>,
  platform: AdPlatform,
  match: AudienceMatch,
): boolean {
  const ways = listPlatformWays(platform, match);
  return platforms.includes(platform) && ways.every((way) => matchedBy.includes(way));
}

export function readGivenTicks(
  newest: readonly StoredTick[],
  platform: AdPlatform,
  match: AudienceMatch,
): GivenTicks {
  const covering = newest.filter((tick) => coversPlatform(tick, platform, match));
  const find = (wanted: TickKind) => covering.find(({ kind }) => kind === wanted);
  return {
    answers: new Set(find('agreement')?.answers),
    hasUsNotice: find('us_notice') !== undefined,
    hasGoogleTick: find('google_first_party') !== undefined,
  };
}

export function listNeededTicks(
  { level }: Pick<AskedPerson, 'level'>,
  platform: AdPlatform,
): TickKind[] {
  return [
    level === 'opt_out' ? 'us_notice' : 'agreement',
    ...(platform === 'google_ads' ? (['google_first_party'] as const) : []),
  ];
}

export function findMissingTicks(
  person: AskedPerson,
  platform: AdPlatform,
  given: GivenTicks,
): TickKind[] {
  const isGiven: Record<TickKind, boolean> = {
    agreement: person.answers.some((answer) => given.answers.has(answer)),
    us_notice: given.hasUsNotice,
    google_first_party: given.hasGoogleTick,
  };
  return listNeededTicks(person, platform).filter((kind) => !isGiven[kind]);
}

export const usNoticeTick =
  'Our privacy notice says that we share contact details with ad platforms. We follow opt-outs, including "Do not sell or share" requests, and put them on do not contact. The list has no sensitive details, such as health, religion, race or exact location, and nobody under 16.';
export const googleTick =
  "These people gave us their details directly, and we accept Google's Customer Match policy";

const namedFirst: readonly AdPlatform[] = ['meta', 'linkedin', 'google_ads'];

export function sortByName<Shown extends { platform: AdPlatform }>(shown: readonly Shown[]) {
  return shown.toSorted(
    (left, right) => namedFirst.indexOf(left.platform) - namedFirst.indexOf(right.platform),
  );
}

const list = new Intl.ListFormat('en-GB');

export function namePlatforms(platforms: readonly AdPlatform[]) {
  const named = namedFirst.filter((platform) => platforms.includes(platform));
  return list.format(named.map((platform) => platformLabels[platform]));
}

export function describeTick(kind: TickKind, platforms: readonly AdPlatform[]): string {
  const words: Record<TickKind, string> = {
    agreement: `They gave us these details themselves and agreed to ads on ${namePlatforms(platforms)}. It was their choice, not a condition.`,
    us_notice: usNoticeTick,
    google_first_party: googleTick,
  };
  return words[kind];
}
