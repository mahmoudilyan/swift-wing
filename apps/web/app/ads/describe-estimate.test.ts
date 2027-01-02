import { nobodyReasons } from '@swift-wing/shared';
import type { PlatformCount } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeMinimums,
  describePlatformReach,
  describeReach,
  describeWait,
  describeWithDetails,
} from './describe-estimate.ts';

const linkedin: PlatformCount = {
  upTo: 2100,
  about: null,
  nobodyBecause: null,
  leftOut: [],
};
const meta: PlatformCount = {
  upTo: 0,
  about: null,
  nobodyBecause: 'no_emails',
  leftOut: [{ country: 'US', reason: 'no_details', count: 2100 }],
};
test('the number is the one the next sync plans with, whatever was matched before', () => {
  expect(describeReach([linkedin, meta])).toBe('Up to 2,100 people');
  expect(describeReach([{ ...linkedin, about: 1600 }, meta])).toBe('Up to 2,100 people');
  expect(describeReach([{ ...linkedin, upTo: 1 }])).toBe('Up to 1 person');
  expect(describeReach([meta])).toBe('Nobody yet');
  expect(describeReach([])).toBe('Nobody yet');
});

test('each platform says how many, or why nobody', () => {
  expect(describePlatformReach(linkedin, 2100)).toEqual({
    value: 'Up to 2,100 of 2,100',
    share: 1,
  });
  expect(describePlatformReach({ ...linkedin, about: 1050 }, 2100)).toEqual({
    value: 'Up to 2,100 of 2,100, about 1,050 matched',
    share: 1,
  });
  expect(
    nobodyReasons.map(
      (nobodyBecause) => describePlatformReach({ ...meta, nobodyBecause }, 2100).value,
    ),
  ).toEqual([
    'Nobody, there are no emails',
    'Nobody, there are no emails or phones',
    'Nobody, there are no phones',
    'Nobody, there are no names with a company',
    'Nobody, Swiftwing found these details',
  ]);
  expect(describePlatformReach({ ...meta, nobodyBecause: null }, 0).value).toBe('Nobody yet');
});

test('the smallest audiences and the slowest platform are named', () => {
  expect(describeMinimums(['linkedin', 'meta', 'google_ads'])).toBe(
    'The platform decides who it recognises. LinkedIn runs ads from 300 people up. Google Ads runs ads from 100 people up.',
  );
  expect(describeMinimums(['meta'])).toBe('The platform decides who it recognises.');
  expect(describeWait(['meta', 'linkedin'])).toBe(
    'No credits. LinkedIn takes up to 2 days to match.',
  );
  expect(describeWait(['meta'])).toBe('No credits. Meta takes up to 1 day to match.');
  expect(describeWait([])).toBe('No credits.');
});

test('leads with a detail are counted in words', () => {
  expect([0, 1, 2100].map(describeWithDetails)).toEqual([
    'None yet',
    '1 lead has it',
    '2,100 leads have them',
  ]);
});
