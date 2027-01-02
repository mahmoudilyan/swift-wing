import { expect, test } from 'vitest';
import { describeCountries } from './describe-countries.ts';

test.each([
  [[], undefined],
  [['US'], undefined],
  [
    ['DE'],
    'Your company works in Germany, so only people with a date when they agreed to ads can be sent.',
  ],
  [
    ['DE', 'FR', 'US'],
    'Your company works in Germany and France, so only people with a date when they agreed to ads can be sent.',
  ],
  [['EG'], 'Your company works in Egypt, so nobody can be sent to ad platforms.'],
  [
    ['DE', 'EG', 'SA', 'US'],
    'Your company works in Egypt and Saudi Arabia, so nobody can be sent to ad platforms.',
  ],
])('says what %j mean for everybody', (countries, words) => {
  expect(describeCountries(countries)).toBe(words);
});
