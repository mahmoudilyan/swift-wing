import { agreeOnAmount } from './money-in-text.ts';

export type FundingEvent = {
  id: string;
  round: string;
  amount: number | null;
  happenedOn: string | null;
  foundAt: Date;
  investors: string[];
  link: string | null;
};
export type DatedRound = FundingEvent & { happenedOn: string };
export type StoryFacts = {
  firstPublishedAt: Date;
  lastPublishedAt: Date;
  amounts: readonly number[];
};
type Article = { publishedAt: Date; amounts: readonly number[] };
type RoundFacts = Pick<DatedRound, 'amount' | 'happenedOn' | 'id' | 'round'>;

const dayMs = 24 * 60 * 60 * 1000;
export const oldestRoundDays = 90;
const longestBeforeNewsDays = 30;
const longestAfterNewsDays = 14;
const storyLastsDays = 30;
const amountFollowsDays = 7;
const sameRoundDays = 45;

const shownNames: Readonly<Partial<Record<string, string>>> = {
  ico: 'ICO',
  ido: 'IDO',
  ipo: 'IPO',
  pipe: 'PIPE',
  safe: 'SAFE',
};
const vagueCategories: ReadonlySet<string> = new Set(['other', 'series', 'venture']);

function readDay(at: Date) {
  return at.toISOString().slice(0, 10);
}

function countDays(from: Date | string, to: Date | string) {
  const read = (value: Date | string) =>
    Date.parse(typeof value === 'string' ? value : readDay(value));
  return Math.round((read(to) - read(from)) / dayMs);
}

export function nameRound(type: string | null, categories: readonly string[]) {
  const slug = type ?? categories.find((category) => !vagueCategories.has(category)) ?? '';
  const name = shownNames[slug];
  if (name !== undefined) {
    return name;
  }
  const words = slug
    .replaceAll('_plus', '+')
    .replace(/^pre_/, 'pre-')
    .replace(/series_([a-j])/, (_, letter: string) => `Series ${letter.toUpperCase()}`)
    .replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function fitsAmount(amounts: readonly number[], amount: number | null) {
  return amount !== null && amounts.some((other) => agreeOnAmount(other, amount));
}

function isInTime(happenedOn: string, { firstPublishedAt }: StoryFacts, at: Date) {
  const age = countDays(happenedOn, at);
  const beforeNews = countDays(happenedOn, firstPublishedAt);
  return (
    age >= 0 &&
    age <= oldestRoundDays &&
    beforeNews <= longestBeforeNewsDays &&
    beforeNews >= -longestAfterNewsDays
  );
}

function isOtherSum(amounts: readonly number[], amount: number | null) {
  return amounts.length > 0 && amount !== null && !fitsAmount(amounts, amount);
}

function areOtherSums(left: readonly number[], right: readonly number[]) {
  const agrees = left.some((amount) => fitsAmount(right, amount));
  return left.length > 0 && right.length > 0 && !agrees;
}

function dateRound(story: StoryFacts, event: FundingEvent, at: Date): DatedRound[] {
  const { amounts, firstPublishedAt } = story;
  const { amount, foundAt, happenedOn } = event;
  if (happenedOn === null) {
    return countDays(firstPublishedAt, foundAt) >= 0 && fitsAmount(amounts, amount)
      ? [{ ...event, happenedOn: readDay(firstPublishedAt) }]
      : [];
  }
  return isInTime(happenedOn, story, at) && !isOtherSum(amounts, amount)
    ? [{ ...event, happenedOn }]
    : [];
}

export function confirmRound(
  story: StoryFacts,
  events: readonly FundingEvent[],
  at: Date,
): DatedRound | undefined {
  const rank = ({ amount, investors, round }: DatedRound) =>
    (fitsAmount(story.amounts, amount) ? 8 : 0) +
    (round === '' ? 0 : 4) +
    (amount === null ? 0 : 2) +
    (investors.length === 0 ? 0 : 1);
  const [best] = events
    .flatMap((event) => dateRound(story, event, at))
    .toSorted(
      (left, right) => rank(right) - rank(left) || right.happenedOn.localeCompare(left.happenedOn),
    );
  return best;
}

export function findStory<Story extends StoryFacts>(
  stories: readonly Story[],
  { amounts, publishedAt }: Article,
): Story | undefined {
  const measure = (story: Story) => {
    const { firstPublishedAt, lastPublishedAt } = story;
    const distance = Math.max(
      0,
      countDays(publishedAt, firstPublishedAt),
      countDays(lastPublishedAt, publishedAt),
    );
    const isSameSum = story.amounts.some((amount) => fitsAmount(amounts, amount));
    const isFirstSum = story.amounts.length === 0 && amounts.length > 0;
    const fits =
      !areOtherSums(story.amounts, amounts) &&
      Math.abs(countDays(firstPublishedAt, publishedAt)) <= storyLastsDays &&
      (!isFirstSum || distance <= amountFollowsDays);
    return fits ? [{ story, isSameSum, distance }] : [];
  };
  return stories
    .flatMap(measure)
    .toSorted(
      (left, right) =>
        Number(right.isSameSum) - Number(left.isSameSum) || left.distance - right.distance,
    )[0]?.story;
}

export function findFirstNews(
  stories: readonly StoryFacts[],
  { amounts, firstPublishedAt }: StoryFacts,
  amount: number | null,
): Date {
  const known = amount === null ? amounts : [...amounts, amount];
  const earlier = stories.filter((other) => {
    const daysBefore = countDays(other.firstPublishedAt, firstPublishedAt);
    return daysBefore >= 0 && daysBefore <= storyLastsDays && !areOtherSums(other.amounts, known);
  });
  const moments = earlier.map((other) => other.firstPublishedAt.getTime());
  return new Date(Math.min(firstPublishedAt.getTime(), ...moments));
}

function isSameRound(left: RoundFacts, right: RoundFacts) {
  const isSameKind = left.round === '' || right.round === '' || left.round === right.round;
  const isSameSum =
    left.amount === null || right.amount === null || agreeOnAmount(left.amount, right.amount);
  const isNear = Math.abs(countDays(left.happenedOn, right.happenedOn)) <= sameRoundDays;
  return isSameKind && isSameSum && isNear;
}

export function findSameRound<Round extends RoundFacts>(
  known: readonly Round[],
  round: RoundFacts,
): Round | undefined {
  return known.find((other) => other.id === round.id || isSameRound(other, round));
}

export function readRoundKey({ domain, roundId }: { domain: string; roundId: string }) {
  return `${domain} ${roundId}`;
}
