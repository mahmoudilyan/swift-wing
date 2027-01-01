import { expect, test } from 'vitest';
import { companyCountriesSchema } from './company-countries.ts';

test('keeps each country once, as a code in order', () => {
  expect(companyCountriesSchema.parse(['us', ' SA ', 'DE', 'US'])).toEqual(['DE', 'SA', 'US']);
  expect(companyCountriesSchema.parse(['PR'])).toEqual(['PR']);
});

test.each([[[]], [['XX']], [['US', '']], [['Germany']], [['USA']], [['EU']], [[null]], ['US']])(
  'refuses %j',
  (countries) => {
    expect(companyCountriesSchema.safeParse(countries).success).toBe(false);
  },
);
