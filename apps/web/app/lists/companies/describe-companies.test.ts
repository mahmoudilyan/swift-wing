import type { CompanyQuery } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  chooseExamples,
  countMatch,
  describeChecks,
  describeCheckTime,
  describeMatchCount,
  describeNobody,
  describeNumber,
  describeParts,
  explainUpTo,
  findAmountProblem,
  hasTooFewCredits,
  nameUnknownChoice,
  suggestAmount,
} from './describe-companies.ts';
import type { CompanyMatch } from './describe-companies.ts';

const query: CompanyQuery = {
  technologies: ['salla', 'zid'],
  without: [],
  match: 'any',
  countries: ['AE', 'BH', 'KW', 'OM', 'QA', 'SA'],
  includeUnknownCountry: true,
  seenWithinDays: 180,
  contact: 'any',
  needsProducts: false,
};
const rose = {
  domain: 'rose.example',
  name: 'متجر الورد',
  country: 'SA',
  isCountryKnown: true,
  technologies: ['salla', 'tabby'],
  hasEmail: true,
  hasPhone: false,
  hasFewProducts: false,
};
const oud = {
  ...rose,
  domain: 'oud.example',
  country: null,
  isCountryKnown: false,
  technologies: ['zid'],
  hasEmail: false,
};
const match: CompanyMatch = {
  status: 'done',
  id: '0193b4c0-0000-7000-8000-000000000001',
  matchCount: 2345,
  unknownCountryCount: 6700,
  isExact: true,
  companies: [rose, oud],
};

test('shows the numbers with and without a country', () => {
  const total = countMatch(query, match);
  expect(describeMatchCount(total)).toBe('9,045 stores match');
  expect(describeParts(query, match)).toBe(
    '2,345 in the Gulf, 6,700 with no country at the source.',
  );
  const known = { ...query, includeUnknownCountry: false };
  expect(describeNumber(countMatch(known, match))).toBe('2,345');
  expect(describeParts(known, match)).toBe(
    '2,345 in the Gulf. 6,700 with no country at the source left out.',
  );
  expect(describeParts({ ...query, countries: [] }, match)).toBeUndefined();
});

test('says who is left out before anybody pays', () => {
  expect(describeChecks({ leaveOutKnown: true })).toBe(
    'Each website is checked before you pay. Companies that are gone, or in your lists already, are left out.',
  );
  expect(describeChecks({ leaveOutKnown: false })).toBe(
    'Each website is checked before you pay. Companies that are gone are left out.',
  );
});

test('names the choice about countries before anything is counted', () => {
  expect(nameUnknownChoice(null)).toBe('Add companies with no country at the source');
  expect(nameUnknownChoice(match)).toBe('Add 6,700 with no country at the source');
});

test('says up to, and why, when only the check of a website can tell', () => {
  const narrow: CompanyQuery = {
    ...query,
    technologies: ['salla'],
    without: ['tabby', 'tamara'],
    contact: 'email',
  };
  expect(describeMatchCount(countMatch(narrow, match))).toBe('Up to 9,045 stores match');
  expect(explainUpTo(narrow, match)).toBe(
    'Whether a website shows an email address and has no Tabby or Tamara is only known once it is checked, so you may get fewer.',
  );
  const shops: CompanyQuery = { ...query, technologies: ['woocommerce'], needsProducts: true };
  expect(describeMatchCount(countMatch(shops, match))).toBe('Up to 9,045 stores match');
  expect(explainUpTo(shops, match)).toBe(
    'Whether a website sells 5 products or more is only known once it is checked, so you may get fewer.',
  );
  expect(explainUpTo(query, match)).toBe('');
  expect(explainUpTo(query, { ...match, isExact: false })).toBe(
    'A company that uses several of these tools is counted more than once.',
  );
  expect(
    describeMatchCount(countMatch(narrow, { ...match, matchCount: 0, unknownCountryCount: 0 })),
  ).toBe('0 stores match');
});

test('shows only examples that fit every choice', () => {
  const show = (change: Partial<CompanyQuery>) =>
    chooseExamples({ ...query, ...change }, match).map(({ domain }) => domain);
  expect(chooseExamples(query, match)[0]).toEqual({
    domain: 'rose.example',
    name: 'متجر الورد',
    country: 'Saudi Arabia',
    uses: 'Salla, Tabby',
  });
  expect(show({ includeUnknownCountry: false })).toEqual(['rose.example']);
  expect(show({ contact: 'email_or_phone' })).toEqual(['rose.example']);
  expect(show({ contact: 'phone' })).toEqual([]);
  expect(show({ without: ['tabby'] })).toEqual(['oud.example']);
  const empty = { ...match, companies: [rose, { ...oud, hasFewProducts: true }] };
  const list = (needsProducts: boolean) =>
    chooseExamples({ ...query, needsProducts }, empty).map(({ domain }) => domain);
  expect(list(true)).toEqual(['rose.example']);
  expect(list(false)).toEqual(['rose.example', 'oud.example']);
});

test('tells what to change when nothing matches', () => {
  const known = { ...query, includeUnknownCountry: false };
  expect(describeNobody(known, { ...match, matchCount: 0, unknownCountryCount: 1 })).toBe(
    'For 1 company the source knows no country. Add them, or choose more countries.',
  );
  const none = { ...match, matchCount: 0, unknownCountryCount: 0 };
  expect(describeNobody({ ...query, match: 'all' }, none)).toMatch(/^Ask for any of these tools/);
  expect(describeNobody(query, none)).toMatch(/^Choose more countries or tools/);
});

test('asks for no more companies than match, fit and can be paid', () => {
  const total = countMatch(query, match);
  const free = { total, creditsLeft: null, priceMicros: 2000 };
  expect(suggestAmount(free)).toBe(500);
  expect(suggestAmount({ ...free, creditsLeft: 10.1 })).toBe(50);
  expect(suggestAmount({ ...free, creditsLeft: 10.1, priceMicros: 10_000 })).toBe(10);
  expect(suggestAmount({ ...free, total: { ...total, count: 7 } })).toBe(7);
  const check = (amount: number | null, creditsLeft: number | null = null) =>
    findAmountProblem(amount, { ...free, creditsLeft });
  expect(check(500)).toBeUndefined();
  expect(check(null)).toBe('Enter how many companies to add.');
  expect(check(9046)).toBe('Only 9,045 stores match.');
  expect(check(51, 10.1)).toBe('You have 10.1 credits left, enough for 50 companies.');
  expect(hasTooFewCredits(null, { creditsLeft: 0.1, priceMicros: 2000 })).toBe(true);
  expect(findAmountProblem(50_001, { ...free, total: { ...total, count: 90_000 } })).toBe(
    'Add at most 50,000 companies at a time.',
  );
});

test('says before anything is paid how long the checks take', () => {
  const words = (amount: number | null, storeSeconds = 2, technologies = query.technologies) =>
    describeCheckTime({ ...query, technologies }, { amount, storeSeconds })?.split(', or')[0];

  expect(words(10)).toBe('Takes about a minute');
  expect(words(500)).toBe('Takes about 21 minutes');
  expect(words(500, 10)).toBe('Takes about 2 hours');
  expect(words(500, 2, ['shopify'])).toBe('Takes about 21 minutes');
  expect(words(500, 2, ['storeep'])).toBe('Takes about 21 minutes');
  expect(words(5000, 2, ['woocommerce'])).toBe('Takes about 10 minutes');
  expect(words(50_000, 10)).toBe('Takes about 7 days');
  expect(words(null)).toBeUndefined();
  expect(describeCheckTime(null, { amount: 5, storeSeconds: 2 })).toBeUndefined();
});
