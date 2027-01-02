import type { AdPlatform, Estimate, LeftOutGroup, LeftOutReason } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeReachAd, findReach, listReachSteps, reachNotes } from './describe-reach.ts';

const listId = '0193b4c0-0000-7000-8000-000000000001';
const closedLine = 'Your company works in Egypt, so nobody can be sent for now.';

function group(
  country: string | null,
  count: number,
  reason: LeftOutReason = 'closed',
): LeftOutGroup {
  return { country, count, reason };
}

function count(platform: AdPlatform, ...leftOut: LeftOutGroup[]): Estimate['platforms'][number] {
  return { platform, leftOut, upTo: 0, about: null, nobodyBecause: null, withoutTicks: [] };
}

function estimateOf(...platforms: Estimate['platforms']): Estimate {
  const nobody = { waiting: 0, given: null };
  return {
    leadCount: 100,
    withNameAndCompany: 100,
    withEmail: 100,
    withPhone: 0,
    platforms,
    needs: {
      ...{ answers: [], otherAnswers: 0, hasUsPeople: false, hasGooglePeople: false },
      ...{ agreement: nobody, usNotice: nobody, google: nobody, waitingFor: [] },
    },
  };
}

type Form = Parameters<typeof findReach>[0];
type Changes = Partial<Form['values']> & Partial<Form['counting']> & { closedLine?: string };

function find(estimate: Estimate | undefined, changes: Changes = {}) {
  const { hasAnswer = true, closedLine: closed, ...values } = changes;
  return findReach({
    closedLine: closed,
    counting: { estimate, hasAnswer },
    values: { listId, platforms: ['meta'], ...values },
  });
}

test('more than half of the leads have to be left out, exactly half is not enough', () => {
  expect(find(estimateOf(count('meta', group('SA', 51))))).toEqual({ country: 'SA' });
  expect(find(estimateOf(count('meta', group('SA', 50))))).toBeUndefined();
  expect(find(estimateOf(count('meta', group('SA', 30), group('EG', 21))))).toEqual({
    country: 'SA',
  });
  expect(find({ ...estimateOf(count('meta', group('SA', 51))), leadCount: 101 })).toEqual({
    country: 'SA',
  });
  expect(find({ ...estimateOf(count('meta')), leadCount: 0 })).toBeUndefined();
});

test.each([
  ['whose answer is one too many or too long to confirm', 'not_confirmed'],
  ['of a person who is sent by another lead', 'same_person'],
] as const)(
  'leads %s do not count, because cleaning up the list solves it, and do not choose the country',
  (_, reason) => {
    expect(find(estimateOf(count('meta', group('DE', 90, reason))))).toBeUndefined();
    const half = [group('DE', 50, reason), group('SA', 50)];
    expect(find(estimateOf(count('meta', ...half)))).toBeUndefined();
    const most = [group('SA', 51), group('DE', 49, reason)];
    expect(find(estimateOf(count('meta', ...most)))).toEqual({ country: 'SA' });
  },
);

test('a lead that only counts until a tick is given never shows the box', () => {
  const withTicks = count('meta', group('SA', 50), group('DE', 2, 'same_person'));
  const open = [group('SA', 50), group('DE', 2, 'no_agreement'), group('DE', 48, 'not_confirmed')];
  const waiting = { ...count('meta', ...open), missing: ['agreement' as const] };
  const estimate = estimateOf({ ...withTicks, withoutTicks: [waiting] });
  expect(find(estimate)).toBeUndefined();
});

test('the country is the one with the most leads in all its groups', () => {
  const groups = [
    group('DE', 30, 'no_agreement'),
    group('SA', 25),
    group('SA', 20, 'do_not_contact'),
  ];
  expect(find(estimateOf(count('meta', ...groups)))).toEqual({ country: 'SA' });
});

test('of equal countries the first one is named', () => {
  const groups = [group('SA', 30), group('EG', 20), group('EG', 10, 'do_not_contact')];
  expect(find(estimateOf(count('meta', ...groups)))).toEqual({ country: 'SA' });
});

test('no country is named when it is not known for the most leads', () => {
  const groups = [group(null, 40, 'no_agreement'), group('SA', 30)];
  expect(find(estimateOf(count('meta', ...groups)))).toEqual({ country: null });
});

test('the groups of Meta decide, and without Meta those of the first chosen platform', () => {
  const estimate = estimateOf(
    count('google_ads', group('FR', 60)),
    count('linkedin', group('SA', 60)),
    count('meta', group('EG', 10)),
  );
  const all = ['linkedin', 'meta', 'google_ads'] as const;
  expect(find(estimate, { platforms: [...all] })).toBeUndefined();
  expect(find(estimate, { platforms: ['linkedin', 'google_ads'] })).toEqual({ country: 'SA' });
  expect(find(estimate, { platforms: ['google_ads'] })).toEqual({ country: 'FR' });
});

test('while Meta is still counted, the platforms that are counted decide', () => {
  const estimate = estimateOf(count('linkedin', group('SA', 60)));
  const platforms: AdPlatform[] = ['linkedin', 'meta'];
  expect(find(estimate, { platforms })).toEqual({ country: 'SA' });
  expect(find(estimate, { platforms: ['meta'] })).toBeUndefined();
});

test.each([undefined, closedLine])(
  'nothing shows without a list, a platform or a first count, closed by: %s',
  (closed) => {
    const estimate = estimateOf(count('meta', group('SA', 60)));
    const changes = closed === undefined ? {} : { closedLine: closed };
    expect(find(estimate, { ...changes, listId: null })).toBeUndefined();
    expect(find(estimate, { ...changes, platforms: [] })).toBeUndefined();
    expect(find(undefined, { ...changes, hasAnswer: false })).toBeUndefined();
  },
);

test('numbers from before the countries of the company were taken away show nothing', () => {
  const estimate = estimateOf(count('meta', group('SA', 60)));
  expect(find(estimate, { companyCountries: ['US'] })).toEqual({ country: 'SA' });
  expect(find(estimate, { companyCountries: [] })).toBeUndefined();
});

test('a country of the company that closes everything names the country of the most leads', () => {
  const everybody = [group('SA', 60), group('DE', 30), group('DE', 10, 'do_not_contact')];
  const estimate = estimateOf(count('meta', ...everybody), count('linkedin', group('FR', 100)));
  expect(find(estimate, { closedLine })).toEqual({ country: 'SA' });
  expect(find(estimate, { closedLine, platforms: ['linkedin'] })).toEqual({ country: 'FR' });
  const unknown = estimateOf(count('meta', group(null, 60), group('SA', 40)));
  expect(find(unknown, { closedLine })).toEqual({ country: null });
});

test('a closed form names no country until a count has left everybody out', () => {
  const estimate = estimateOf(count('meta', group('SA', 99)));
  expect(find(estimate, { closedLine })).toEqual({ country: null });
  expect(find(estimateOf(), { closedLine })).toEqual({ country: null });
  expect(find(undefined, { closedLine })).toEqual({ country: null });
  expect(find({ ...estimate, leadCount: 0 }, { closedLine })).toBeUndefined();
  expect(find(undefined)).toBeUndefined();
});

test('the sentence names the country, and is right without one', () => {
  const end = ' who run a business or a page, and say in the ad what kind of business it is for.';
  expect(describeReachAd('SA')).toBe(`Make an ad in Meta for people in Saudi Arabia${end}`);
  expect(describeReachAd(null)).toBe(`Make an ad in Meta for people${end}`);
});

test.each([
  ['US', 'in the United States'],
  ['AE', 'in the United Arab Emirates'],
  ['EU', 'in the European Union'],
  ['NL', 'in the Netherlands'],
  ['DO', 'in the Dominican Republic'],
  ['KY', 'in the Cayman Islands'],
  ['GM', 'in the Gambia'],
  ['CD', 'in the Democratic Republic of the Congo'],
  ['GS', 'in South Georgia and the South Sandwich Islands'],
  ['EG', 'in Egypt'],
  ['NZ', 'in New Zealand'],
])('the country %s is written as "%s"', (country, place) => {
  expect(describeReachAd(country)).toContain(`for people ${place} who run`);
});

test('the steps say everything that has to be done, and promise nothing', () => {
  const [, ...others] = listReachSteps(null);
  expect(listReachSteps('SA')).toEqual([
    'In Meta Ads Manager, choose where the ad is shown: in Saudi Arabia.',
    ...others,
  ]);
  expect(listReachSteps(null)).toEqual([
    'In Meta Ads Manager, choose the country where the ad is shown.',
    'Suggest business owners and page admins as the audience.',
    'Say in the ad who it is for, for example "An app for stores on Zid".',
    'Use no logo of another company, such as Zid, and ask that company before you use its name.',
    'Put your own company and contact details in the ad.',
    'Later, advertise again to people who reacted to the ad or to your page on Meta.',
  ]);
  expect(reachNotes).toEqual([
    'Meta decides which suggestions exist in a country. Such ads also reach other people.',
    'Ads to visitors of a website need their consent first where people have to agree to ads, and also where nobody can be sent for now.',
  ]);
});
