import { getCountries } from 'libphonenumber-js';
import { expect, test } from 'vitest';
import {
  chosenCountriesSchema,
  companyCountriesSchema,
  listCountryNames,
  nameCountry,
} from './company-countries.ts';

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

test('a choice can still be empty, and is cleaned in the same way', () => {
  expect(chosenCountriesSchema.parse([])).toEqual([]);
  expect(chosenCountriesSchema.parse(['us', ' SA ', 'US'])).toEqual(['SA', 'US']);
  expect(chosenCountriesSchema.safeParse(['XX']).success).toBe(false);
});

test('names the countries as one list', () => {
  expect(listCountryNames(['DE'])).toBe('Germany');
  expect(listCountryNames(['DE', 'EG', 'SA'])).toBe('Germany, Egypt and Saudi Arabia');
});

test('names one country, and says when it is not known', () => {
  expect(['DE', 'EU', null, 'XX'].map(nameCountry)).toEqual([
    'Germany',
    'European Union',
    'Not known',
    'XX',
  ]);
});

test('every country a phone number can point to has a name of its own', () => {
  expect(['XK', 'AC', 'TA'].map(nameCountry)).toEqual([
    'Kosovo',
    'Ascension Island',
    'Tristan da Cunha',
  ]);
  const codes = getCountries();
  expect(codes.filter((code) => nameCountry(code) === code)).toEqual([]);
  expect(new Set(codes.map(nameCountry)).size).toBe(codes.length);
});
