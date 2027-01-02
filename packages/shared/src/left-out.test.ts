import { expect, test } from 'vitest';
import { adCountryRules } from './ad-country-rules.ts';
import type { PlatformEstimate } from './audience-contract.ts';
import { leftOutReasons } from './decide-ad-lead.ts';
import {
  findCount,
  leftOutWords,
  listClosingCountries,
  listTickGaps,
  sortLeftOut,
} from './left-out.ts';

test('names every reason in the order in which they count', () => {
  expect(leftOutReasons.map((reason) => leftOutWords[reason])).toEqual([
    'On do not contact',
    "Can't be sent for now",
    'No date when they agreed',
    'Swiftwing found these details',
    'No email or phone',
    'Needs your confirmation',
    'Same person as another lead',
  ]);
});

test('the largest group comes first, and equal ones never change places', () => {
  const groups = [
    { country: null, reason: 'no_agreement', count: 4 },
    { country: 'US', reason: 'no_details', count: 4 },
    { country: 'FR', reason: 'no_agreement', count: 4 },
    { country: 'DE', reason: 'no_agreement', count: 4 },
    { country: 'SA', reason: 'closed', count: 9 },
  ] as const;
  const sorted = [groups[4], groups[3], groups[2], groups[0], groups[1]];
  expect(sortLeftOut(groups)).toEqual(sorted);
  expect(sortLeftOut(groups.toReversed())).toEqual(sorted);
});

test('names only the countries of a company that close everything', () => {
  expect(listClosingCountries(['US', 'DE'], ['meta'])).toEqual([]);
  expect(listClosingCountries(['EG', 'US'], ['meta'])).toEqual(['EG']);
  expect(listClosingCountries(['EG', 'SA', 'US'], [])).toEqual(['EG', 'SA']);
  const saudiOn = adCountryRules.map((rule) => ({ ...rule, isOff: false }));
  expect(listClosingCountries(['SA'], ['linkedin'], saudiOn)).toEqual(['SA']);
  expect(listClosingCountries(['SA'], ['linkedin', 'meta'], saudiOn)).toEqual([]);
});

test('a platform is counted for every set of ticks that can be missing there', () => {
  expect(listTickGaps([])).toEqual([]);
  expect(listTickGaps(['agreement'])).toEqual([['agreement']]);
  expect(listTickGaps(['agreement', 'us_notice', 'google_first_party'])).toEqual([
    ['google_first_party'],
    ['agreement'],
    ['us_notice'],
    ['agreement', 'us_notice'],
  ]);
});

function count(upTo: number) {
  return { upTo, about: null, nobodyBecause: null, leftOut: [] };
}

test('the count of the ticks that are open is found, and a tick for another platform is no gap', () => {
  const google: PlatformEstimate = {
    ...count(10),
    platform: 'google_ads',
    withoutTicks: [
      { ...count(0), missing: ['google_first_party'] },
      { ...count(6), missing: ['agreement'] },
      { ...count(4), missing: ['us_notice'] },
      { ...count(1), missing: ['agreement', 'us_notice'] },
    ],
  };
  const meta: PlatformEstimate = {
    ...count(8),
    platform: 'meta',
    withoutTicks: [{ ...count(3), missing: ['agreement'] }],
  };
  expect(findCount(google, []).upTo).toBe(10);
  expect(findCount(google, ['us_notice']).upTo).toBe(4);
  expect(findCount(google, ['us_notice', 'agreement']).upTo).toBe(1);
  expect(findCount(google, ['agreement', 'google_first_party']).upTo).toBe(0);
  expect(findCount(meta, ['google_first_party', 'us_notice']).upTo).toBe(8);
  expect(findCount(meta, ['agreement', 'us_notice']).upTo).toBe(3);
});
