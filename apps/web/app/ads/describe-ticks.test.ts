import { expect, test } from 'vitest';
import type { ShownTick } from './audience-ticks.ts';
import {
  describeAnswerCount,
  describeGiven,
  describeNews,
  describeOtherAnswers,
  describeUnconfirmed,
  describeWaiting,
} from './describe-ticks.ts';

const nothingNew = { platforms: [], ways: [], answerCount: 0 };
const given = {
  ...{ byName: 'Ines Falk', at: '2027-01-02T10:00:00Z' },
  ...{ platforms: ['meta' as const], ways: ['email' as const] },
};
const tick: ShownTick = {
  ...{ kind: 'agreement', status: 'open', given: null, news: nothingNew, waiting: 154 },
};

test('says how many people wait for a tick, and where', () => {
  expect(describeWaiting(tick)).toBe('154 people are left out until you tick this.');
  expect(describeWaiting({ ...tick, waiting: 1 })).toBe(
    '1 person is left out until you tick this.',
  );
  expect(describeWaiting({ ...tick, waiting: 0 })).toBeUndefined();
  expect(describeWaiting({ ...tick, status: 'ticked' })).toBeUndefined();
  expect(describeWaiting({ ...tick, kind: 'google_first_party' })).toBe(
    '154 people are left out at Google Ads until you tick this.',
  );
  const stays = 'Anybody who was sent before stays as they are.';
  expect(
    describeWaiting({ ...tick, given, news: { ...nothingNew, platforms: ['linkedin'] } }),
  ).toBe(`154 people are left out at LinkedIn until you tick this. ${stays}`);
  expect(
    describeWaiting({
      ...{ ...tick, given },
      news: { ...nothingNew, platforms: ['linkedin'], answerCount: 1 },
    }),
  ).toBe(`154 people are left out until you tick this. ${stays}`);
});

test('says what is new, and who confirmed before', () => {
  expect(describeNews(tick)).toBeUndefined();
  expect(describeNews({ ...tick, given })).toBeUndefined();
  expect(
    describeNews({
      ...tick,
      given,
      news: { platforms: ['linkedin'], ways: ['phone'], answerCount: 2 },
    }),
  ).toBe('Confirm again. New: LinkedIn, phone and 2 answers.');
  expect(
    describeNews({ ...tick, given, news: { ...nothingNew, ways: ['name'], answerCount: 1 } }),
  ).toBe('Confirm again. New: name and company and 1 answer.');
  const moments = { now: new Date('2027-01-05T10:00:00Z'), timeZone: 'UTC' };
  expect(describeGiven(given, moments)).toBe('Confirmed by Ines Falk, 2 January');
});

test('counts the people of an answer, and those whose answer is not offered', () => {
  expect([describeAnswerCount(1), describeAnswerCount(1200)]).toEqual(['1 person', '1,200 people']);
  const why =
    'because we can confirm at most 500 answers of up to 300 characters each. Use fewer or shorter answers in the list.';
  expect(describeOtherAnswers(12)).toBe(`12 people with other answers are left out, ${why}`);
  expect(describeOtherAnswers(1)).toBe(`1 person with another answer is left out, ${why}`);
});

test('the page says who waits for a confirmation', () => {
  const at = (platform: 'linkedin' | 'meta', leftOut: number, kept = 0) => ({
    ...{ platform, leftOut, kept },
  });
  expect(describeUnconfirmed([at('linkedin', 2), at('meta', 3)])).toBe(
    '3 people are left out at Meta and 2 people at LinkedIn until you confirm them.',
  );
  expect(describeUnconfirmed([at('meta', 1)])).toBe(
    '1 person is left out at Meta until you confirm them.',
  );
  expect(describeUnconfirmed([at('meta', 0, 200)])).toBe(
    'Nothing new is sent for 200 people who are already at Meta until you confirm them.',
  );
  expect(describeUnconfirmed([at('meta', 3, 1)])).toBe(
    '3 people are left out at Meta until you confirm them. Nothing new is sent for 1 person who is already at Meta until you confirm them.',
  );
  const changed =
    'Your last confirmation does not cover every platform and every way to match. People who need a new one are left out until you give it.';
  expect(describeUnconfirmed([at('meta', 0)])).toBe(changed);
  expect(describeUnconfirmed([at('linkedin', 0), at('meta', 3)])).toBe(
    `3 people are left out at Meta until you confirm them. ${changed}`,
  );
});
