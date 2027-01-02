import {
  longestAgreementAnswer,
  mostAnswers,
  namePlatforms,
  platformLabels,
  sortByName,
} from '@swift-wing/shared';
import type { AudienceDetail, AudienceMatch, TickState } from '@swift-wing/shared';
import { describeLongDay } from '../describe-time.ts';
import type { Moments } from '../describe-time.ts';
import { formatCount, formatNumber } from '../format-count.ts';
import type { ShownTick } from './audience-ticks.ts';

const list = new Intl.ListFormat('en-GB');
const wayWords: Record<keyof AudienceMatch, string> = {
  name: 'name and company',
  email: 'work email',
  phone: 'phone',
};

export function describeAnswerCount(count: number) {
  return `${formatNumber(count)} ${count === 1 ? 'person' : 'people'}`;
}

function describeLeftOut(count: number) {
  return `${describeAnswerCount(count)} ${count === 1 ? 'is' : 'are'} left out`;
}

function describePlace({ given, kind, news }: ShownTick) {
  if (kind === 'google_first_party') {
    return ` at ${platformLabels.google_ads}`;
  }
  const isOnlyThere =
    given !== null && news.platforms.length > 0 && news.ways.length + news.answerCount === 0;
  return isOnlyThere ? ` at ${namePlatforms(news.platforms)}` : '';
}

export function describeWaiting(tick: ShownTick): string | undefined {
  const { given, status, waiting } = tick;
  if (waiting === 0 || status !== 'open') {
    return undefined;
  }
  const stays = given === null ? '' : ' Anybody who was sent before stays as they are.';
  return `${describeLeftOut(waiting)}${describePlace(tick)} until you tick this.${stays}`;
}

export function describeNews({ news }: ShownTick): string | undefined {
  const { answerCount, platforms, ways } = news;
  const words = [
    ...platforms.map((platform) => platformLabels[platform]),
    ...ways.map((way) => wayWords[way]),
    ...(answerCount === 0 ? [] : [formatCount(answerCount, 'answer')]),
  ];
  return words.length === 0 ? undefined : `Confirm again. New: ${list.format(words)}.`;
}

export function describeGiven({ at, byName }: NonNullable<TickState['given']>, moments: Moments) {
  return `Confirmed by ${byName}, ${describeLongDay(at, moments)}`;
}

export function describeOtherAnswers(count: number) {
  const people =
    count === 1
      ? '1 person with another answer is left out'
      : `${formatNumber(count)} people with other answers are left out`;
  return `${people}, because we can confirm at most ${mostAnswers} answers of up to ${longestAgreementAnswer} characters each. Use fewer or shorter answers in the list.`;
}

type Unconfirmed = AudienceDetail['unconfirmed'];

function describeMissing(unconfirmed: Unconfirmed) {
  const missing = unconfirmed.filter(({ leftOut }) => leftOut > 0);
  const places = missing.map(({ leftOut, platform }, index) => {
    const people = index === 0 ? describeLeftOut(leftOut) : describeAnswerCount(leftOut);
    return `${people} at ${platformLabels[platform]}`;
  });
  return places.length === 0 ? [] : [`${list.format(places)} until you confirm them.`];
}

function describeKept(unconfirmed: Unconfirmed) {
  const places = unconfirmed
    .filter(({ kept }) => kept > 0)
    .map(
      ({ kept, platform }) =>
        `${describeAnswerCount(kept)} who ${kept === 1 ? 'is' : 'are'} already at ${platformLabels[platform]}`,
    );
  return places.length === 0
    ? []
    : [`Nothing new is sent for ${list.format(places)} until you confirm them.`];
}

const uncovered =
  'Your last confirmation does not cover every platform and every way to match. People who need a new one are left out until you give it.';

export function describeUnconfirmed(unconfirmed: Unconfirmed) {
  const sorted = sortByName(unconfirmed);
  const isUncovered = sorted.some(({ kept, leftOut }) => kept + leftOut === 0);
  return [
    ...describeMissing(sorted),
    ...describeKept(sorted),
    ...(isUncovered ? [uncovered] : []),
  ].join(' ');
}
