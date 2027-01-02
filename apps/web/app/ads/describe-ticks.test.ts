import type { AudienceDetail } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import type { ShownTick } from './audience-ticks.ts';
import {
  canConfirm,
  describeAnswerCount,
  describeChange,
  describeGiven,
  describeOpenTicks,
  describeOtherAnswers,
  describeUnconfirmed,
  describeWaiting,
  isUncounted,
} from './describe-ticks.ts';

type Asks = AudienceDetail['unconfirmed'][number]['asks'];
const nothingNew = { platforms: [], ways: [], answerCount: 0, isOtherList: false };
const given = {
  ...{ byName: 'Ines Falk', at: '2027-01-02T10:00:00Z' },
  ...{ platforms: ['meta' as const], ways: ['email' as const] },
};
const tick: ShownTick = {
  ...{ kind: 'agreement', status: 'open', given: null, isEmptied: false },
  ...{ news: nothingNew, waiting: 154 },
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
  const notice = { ...tick, kind: 'us_notice' as const };
  expect(describeWaiting(notice)).toBe(
    '154 people in the United States are left out until you tick this.',
  );
  expect(describeWaiting({ ...notice, waiting: 1 })).toBe(
    '1 person in the United States is left out until you tick this.',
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

test('says what is new, while the tick is open, and who confirmed before', () => {
  const again = (news: Partial<typeof tick.news>, change = {}) => ({
    ...{ ...tick, given, news: { ...nothingNew, ...news }, ...change },
  });
  expect(describeChange([tick])).toBeUndefined();
  expect(describeChange([again({})])).toBeUndefined();
  const wider = { platforms: ['linkedin' as const], ways: ['phone' as const] };
  expect(describeChange([again({ ...wider, answerCount: 2 }), again(wider)])).toBe(
    'Confirm again. New: LinkedIn, phone and 2 answers.',
  );
  expect(describeChange([again({ ways: ['name'], answerCount: 1 })])).toBe(
    'Confirm again. New: name and company and 1 answer.',
  );
  expect(describeChange([again(wider, { status: 'ticked' })])).toBeUndefined();
  const moments = { now: new Date('2027-01-05T10:00:00Z'), timeZone: 'UTC' };
  expect(describeGiven(given, moments)).toBe('Confirmed by Ines Falk, 2 January');
});

test('says why a tick is empty again', () => {
  const emptied = (news: Partial<typeof tick.news>) => ({
    ...{ ...tick, isEmptied: true, news: { ...nothingNew, ...news } },
  });
  const linkedin = emptied({ platforms: ['linkedin'] });
  expect(describeChange([linkedin, linkedin])).toBe('You added LinkedIn. Please tick again.');
  expect(describeChange([linkedin, emptied({ ways: ['phone'] })])).toBe(
    'You added LinkedIn and phone. Please tick again.',
  );
  expect(describeChange([emptied({ isOtherList: true })])).toBe(
    'You chose another list. Please tick again.',
  );
  expect(describeChange([emptied({ answerCount: 1 })])).toBe(
    'The list has 1 new answer. Please tick again.',
  );
  expect(describeChange([emptied({})])).toBe('Your choices changed. Please tick again.');
  const again = { ...tick, given, news: { ...nothingNew, platforms: ['meta' as const] } };
  expect(describeChange([again, linkedin])).toBe(
    'Confirm again. New: Meta. You added LinkedIn. Please tick again.',
  );
});

test('says next to the button how many different people need a tick that is open', () => {
  const end = 'a tick under Permission. Nothing new is sent for them without it.';
  const notice: ShownTick = { ...tick, kind: 'us_notice', waiting: 46 };
  const google: ShownTick = { ...tick, kind: 'google_first_party', waiting: 150 };
  const ticked = { status: 'ticked' as const };
  const apart = [
    { kinds: ['agreement' as const], count: 154 },
    { kinds: ['us_notice' as const], count: 46 },
  ];
  expect(describeOpenTicks([tick, notice], apart)).toBe(`200 people still need ${end}`);
  expect(describeOpenTicks([tick, { ...notice, ...ticked }], apart)).toBe(
    `154 people still need ${end}`,
  );
  expect(describeOpenTicks([tick], [{ kinds: ['agreement'], count: 1 }])).toBe(
    `1 person still needs ${end}`,
  );
  const together = [
    { kinds: ['agreement' as const, 'google_first_party' as const], count: 104 },
    { kinds: ['agreement' as const], count: 50 },
    { kinds: ['us_notice' as const, 'google_first_party' as const], count: 46 },
  ];
  expect(describeOpenTicks([tick, notice, google], together)).toBe(
    '200 people still need a tick under Permission. Nothing new is sent for them where it is missing.',
  );
  const onlyGoogle = [{ ...tick, ...ticked }, { ...notice, ...ticked }, google];
  expect(describeOpenTicks(onlyGoogle, together)).toBe(
    `150 people at Google Ads still need ${end}`,
  );
  const linkedinAdded = {
    ...tick,
    given,
    news: { ...nothingNew, platforms: ['linkedin' as const] },
  };
  expect(describeOpenTicks([linkedinAdded], [{ kinds: ['agreement'], count: 154 }])).toBe(
    '154 people still need a tick under Permission. Nothing new is sent for them where it is missing.',
  );
  const settled = [...onlyGoogle.slice(0, 2), { ...google, ...ticked }];
  expect(describeOpenTicks(settled, together)).toBeUndefined();
  expect(describeOpenTicks([tick, google], [])).toBeUndefined();
});

test('counts the people of an answer, and those whose answer is not offered', () => {
  expect([describeAnswerCount(1), describeAnswerCount(1200)]).toEqual(['1 person', '1,200 people']);
  const why =
    'because we can confirm at most 500 answers of up to 300 characters each. Use fewer or shorter answers in the list.';
  expect(describeOtherAnswers(12, null)).toBe(`12 people with other answers are left out, ${why}`);
  expect(describeOtherAnswers(1, null)).toBe(`1 person with another answer is left out, ${why}`);
  expect(describeOtherAnswers(1, given)).toBe(
    `1 person with another answer is left out, ${why} Anybody who was sent before stays as they are.`,
  );
});

test('the page says who waits for a confirmation', () => {
  const at = (platform: 'linkedin' | 'meta', leftOut: number, kept = 0, asks: Asks = null) => ({
    ...{ platform, leftOut, kept, asks, otherAnswers: 0, otherKept: 0 },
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
  expect(describeUnconfirmed([at('meta', 0, 0, 'again')])).toBe(changed);
  expect(describeUnconfirmed([at('linkedin', 0, 0, 'again'), at('meta', 3)])).toBe(
    `3 people are left out at Meta until you confirm them. ${changed}`,
  );
  expect(describeUnconfirmed([at('linkedin', 0, 0, 'first'), at('meta', 3)])).toBe(
    '3 people are left out at Meta until you confirm them. Some people may need your confirmation for LinkedIn too. They are left out until you give it.',
  );
});

test('the page never asks for a confirmation that nobody can give', () => {
  const nobody = { leftOut: 0, kept: 0, otherKept: 0, asks: null };
  const meta = { platform: 'meta' as const, ...nobody, otherAnswers: 1 };
  const linkedin = { platform: 'linkedin' as const, ...nobody, otherAnswers: 20 };
  const why =
    'because we can confirm at most 500 answers of up to 300 characters each. Use fewer or shorter answers in the list.';
  expect(canConfirm([meta, linkedin])).toBe(false);
  expect(describeUnconfirmed([linkedin, meta])).toBe(
    `1 person with another answer is left out at Meta and 20 people at LinkedIn, ${why}`,
  );
  const waiting = { ...linkedin, otherAnswers: 0, leftOut: 2 };
  expect(canConfirm([meta, waiting])).toBe(true);
  expect(describeUnconfirmed([meta, waiting])).toBe(
    `2 people are left out at LinkedIn until you confirm them. 1 person with another answer is left out at Meta, ${why}`,
  );
});

test('people who were sent before are never said to be left out for their answer', () => {
  const meta = {
    ...{ platform: 'meta' as const, leftOut: 0, kept: 0, asks: null },
    ...{ otherAnswers: 0, otherKept: 1 },
  };
  const why =
    'because we can confirm at most 500 answers of up to 300 characters each. Use fewer or shorter answers in the list.';
  expect(canConfirm([meta])).toBe(false);
  expect(describeUnconfirmed([meta])).toBe(
    `Nothing new is sent for 1 person with another answer who is already at Meta, ${why}`,
  );
  const linkedin = { ...meta, platform: 'linkedin' as const, otherAnswers: 20, otherKept: 3 };
  expect(describeUnconfirmed([linkedin, meta])).toBe(
    `Nothing new is sent for 1 person with another answer who is already at Meta and 3 people with other answers who are already at LinkedIn. 20 people with other answers are left out at LinkedIn, ${why}`,
  );
});

test('before the first count the page asks for nothing', () => {
  const uncounted = {
    ...{ platform: 'meta' as const, leftOut: 0, kept: 0, otherAnswers: 0, otherKept: 0 },
    asks: 'uncounted' as const,
  };
  expect([canConfirm([uncounted]), isUncounted([uncounted]), isUncounted([])]).toEqual([
    ...[false, true, false],
  ]);
});
