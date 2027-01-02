import {
  adPlatforms,
  longestAgreementAnswer,
  mostAnswers,
  namePlatforms,
  platformLabels,
  sortByName,
} from '@swift-wing/shared';
import type { AudienceDetail, AudienceMatch, TickNeeds, TickState } from '@swift-wing/shared';
import { describeLongDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount, formatNumber } from '../format-count.ts';
import type { ShownTick } from './audience-ticks.ts';

const list = new Intl.ListFormat('en-GB');
const matchWays = ['name', 'email', 'phone'] as const;
const wayWords: Record<keyof AudienceMatch, string> = {
  name: 'name and company',
  email: 'work email',
  phone: 'phone',
};

export function describeAnswerCount(count: number) {
  return `${formatNumber(count)} ${count === 1 ? 'person' : 'people'}`;
}

function describeLeftOut(count: number, where = '') {
  return `${describeAnswerCount(count)}${where} ${count === 1 ? 'is' : 'are'} left out`;
}

function describePlace({ given, kind, news }: ShownTick) {
  if (kind === 'google_first_party') {
    return ` at ${platformLabels.google_ads}`;
  }
  const isOnlyThere =
    given !== null && news.platforms.length > 0 && news.ways.length + news.answerCount === 0;
  return isOnlyThere ? ` at ${namePlatforms(news.platforms)}` : '';
}

function describeStay(given: TickState['given']) {
  return given === null ? '' : ' Anybody who was sent before stays as they are.';
}

export function describeWaiting(tick: ShownTick): string | undefined {
  const { given, kind, status, waiting } = tick;
  if (waiting === 0 || status !== 'open') {
    return undefined;
  }
  const where = kind === 'us_notice' ? ' in the United States' : '';
  return `${describeLeftOut(waiting, where)}${describePlace(tick)} until you tick this.${describeStay(given)}`;
}

function joinNews(ticks: readonly ShownTick[]) {
  const news = ticks.map((tick) => tick.news);
  const platforms = adPlatforms.filter((one) => news.some((each) => each.platforms.includes(one)));
  const ways = matchWays.filter((way) => news.some((each) => each.ways.includes(way)));
  return {
    added: [
      ...platforms.map((platform) => platformLabels[platform]),
      ...ways.map((way) => wayWords[way]),
    ],
    answerCount: Math.max(0, ...news.map((each) => each.answerCount)),
    isOtherList: news.some((each) => each.isOtherList),
  };
}

function describeAgain(ticks: readonly ShownTick[]) {
  const { added, answerCount } = joinNews(ticks);
  const words = [...added, ...(answerCount === 0 ? [] : [formatCount(answerCount, 'answer')])];
  return words.length === 0 ? [] : [`Confirm again. New: ${list.format(words)}.`];
}

function describeEmptied(ticks: readonly ShownTick[]) {
  if (ticks.length === 0) {
    return [];
  }
  const { added, answerCount, isOtherList } = joinNews(ticks);
  const reasons = [
    ...(isOtherList ? ['You chose another list.'] : []),
    ...(added.length === 0 ? [] : [`You added ${list.format(added)}.`]),
    ...(answerCount === 0 ? [] : [`The list has ${formatCount(answerCount, 'new answer')}.`]),
  ];
  return [...(reasons.length === 0 ? ['Your choices changed.'] : reasons), 'Please tick again.'];
}

export function describeChange(ticks: readonly ShownTick[]): string | undefined {
  const open = ticks.filter(({ status }) => status === 'open');
  const words = [
    ...describeAgain(open.filter(({ given }) => given !== null)),
    ...describeEmptied(open.filter(({ given, isEmptied }) => given === null && isEmptied)),
  ];
  return words.length === 0 ? undefined : words.join(' ');
}

export const notCounted =
  'The leads are not counted yet. If you save now, people who need your confirmation are not sent until you give it.';

export function describeOpenTicks(
  ticks: readonly ShownTick[],
  waitingFor: TickNeeds['waitingFor'],
): string | undefined {
  const openTicks = ticks.filter(({ status }) => status === 'open');
  const open = openTicks.map(({ kind }) => kind);
  const people = waitingFor
    .filter(({ kinds }) => kinds.some((kind) => open.includes(kind)))
    .reduce((total, { count }) => total + count, 0);
  if (people === 0) {
    return undefined;
  }
  const isGoogleOpen = open.includes('google_first_party');
  const isOnlyGoogle = isGoogleOpen && open.length === 1;
  const place = isOnlyGoogle ? ` at ${platformLabels.google_ads}` : '';
  const isMissingInPart =
    (isGoogleOpen && !isOnlyGoogle) || openTicks.some(({ given }) => given !== null);
  const end = isMissingInPart ? 'where it is missing' : 'without it';
  return `${describeAnswerCount(people)}${place} still ${people === 1 ? 'needs' : 'need'} a tick under Permission. Nothing new is sent for them ${end}.`;
}

export function describeGiven({ at, byName }: NonNullable<TickState['given']>, moments: Moments) {
  return `Confirmed by ${byName}, ${describeLongDay(at, moments)}`;
}

const whyOthers = `because we can confirm at most ${mostAnswers} answers of up to ${longestAgreementAnswer} characters each. Use fewer or shorter answers in the list.`;

function nameOthers(count: number) {
  return `${describeAnswerCount(count)} with ${count === 1 ? 'another answer' : 'other answers'}`;
}

function describeOthers(count: number) {
  return `${nameOthers(count)} ${count === 1 ? 'is' : 'are'} left out`;
}

export function describeOtherAnswers(count: number, given: TickState['given']) {
  return `${describeOthers(count)}, ${whyOthers}${describeStay(given)}`;
}

type Unconfirmed = AudienceDetail['unconfirmed'];

function describePlaces(
  unconfirmed: Unconfirmed,
  countOf: (one: Unconfirmed[number]) => number,
  describe: (count: number) => string,
) {
  const places = unconfirmed
    .filter((one) => countOf(one) > 0)
    .map((one, index) => {
      const people = (index === 0 ? describe : describeAnswerCount)(countOf(one));
      return `${people} at ${platformLabels[one.platform]}`;
    });
  return places.length === 0 ? undefined : list.format(places);
}

function describeMissing(unconfirmed: Unconfirmed) {
  const places = describePlaces(
    unconfirmed,
    ({ leftOut }) => leftOut,
    (count) => describeLeftOut(count),
  );
  return places === undefined ? [] : [`${places} until you confirm them.`];
}

function describeStaying(
  unconfirmed: Unconfirmed,
  countOf: (one: Unconfirmed[number]) => number,
  describe: (count: number) => string,
) {
  const places = unconfirmed
    .filter((one) => countOf(one) > 0)
    .map((one) => {
      const count = countOf(one);
      return `${describe(count)} who ${count === 1 ? 'is' : 'are'} already at ${platformLabels[one.platform]}`;
    });
  return places.length === 0 ? undefined : `Nothing new is sent for ${list.format(places)}`;
}

function describeKept(unconfirmed: Unconfirmed) {
  const words = describeStaying(unconfirmed, ({ kept }) => kept, describeAnswerCount);
  return words === undefined ? [] : [`${words} until you confirm them.`];
}

const uncovered =
  'Your last confirmation does not cover every platform and every way to match. People who need a new one are left out until you give it.';

function describeAsks(unconfirmed: Unconfirmed) {
  const first = unconfirmed.filter(({ asks }) => asks === 'first');
  const too = first.length < unconfirmed.length ? ' too' : '';
  return [
    ...(unconfirmed.some(({ asks }) => asks === 'again') ? [uncovered] : []),
    ...(first.length === 0
      ? []
      : [
          `Some people may need your confirmation for ${namePlatforms(first.map(({ platform }) => platform))}${too}. They are left out until you give it.`,
        ]),
  ];
}

function describeUnconfirmable(unconfirmed: Unconfirmed) {
  const words = [
    describeStaying(unconfirmed, ({ otherKept }) => otherKept, nameOthers),
    describePlaces(unconfirmed, ({ otherAnswers }) => otherAnswers, describeOthers),
  ].filter((text) => text !== undefined);
  return words.length === 0 ? [] : [`${words.join('. ')}, ${whyOthers}`];
}

export function canConfirm(unconfirmed: Unconfirmed) {
  return unconfirmed.some(
    ({ asks, kept, leftOut }) => leftOut + kept > 0 || asks === 'first' || asks === 'again',
  );
}

export function isUncounted(unconfirmed: Unconfirmed) {
  return unconfirmed.some(({ asks }) => asks === 'uncounted');
}

export function describeUnconfirmed(unconfirmed: Unconfirmed) {
  const sorted = sortByName(unconfirmed);
  const asked = sorted.filter((one) => canConfirm([one]));
  return [
    ...describeMissing(asked),
    ...describeKept(asked),
    ...describeAsks(asked),
    ...describeUnconfirmable(sorted),
  ].join(' ');
}
