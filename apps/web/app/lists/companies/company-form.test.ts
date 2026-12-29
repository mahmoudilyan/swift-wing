import { gulfCountries } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  changeCompanyForm,
  includesUnknownCountry,
  readCompanyQuery,
  startCompanyForm,
  suggestName,
} from './company-form.ts';

const open = (search: string) => startCompanyForm(new URLSearchParams(search));
const gulfStores = open('technologies=salla,zid&countries=gulf');

test('starts from the address of the page', () => {
  expect(gulfStores).toMatchObject({
    technologies: ['salla', 'zid'],
    countries: gulfCountries,
    includesUnknown: undefined,
  });
  expect(open('technologies=Shopify,,nothing,shopify&countries=de,xx,DE')).toMatchObject({
    technologies: ['shopify'],
    countries: ['DE'],
  });
  expect(open('countries=mena').countries).toHaveLength(18);
  expect(open('')).toMatchObject({ technologies: [], countries: [] });
});

test('adds stores without a country only where the tool is at home, until somebody decides', () => {
  expect(includesUnknownCountry(gulfStores)).toBe(true);
  expect(includesUnknownCountry(open('technologies=salla,shopify&countries=gulf'))).toBe(false);
  expect(includesUnknownCountry(open('technologies=salla&countries=kw'))).toBe(false);
  expect(includesUnknownCountry(open('technologies=shopify'))).toBe(true);
  const decided = changeCompanyForm(gulfStores, { includesUnknown: false });
  expect(readCompanyQuery(decided)?.includeUnknownCountry).toBe(false);
});

test('forgets a tool to leave out that can no longer be proven missing', () => {
  const salla = changeCompanyForm(open('technologies=salla'), { without: ['tabby', 'tamara'] });
  expect(salla.without).toEqual(['tabby', 'tamara']);
  expect(changeCompanyForm(salla, { technologies: ['salla', 'tabby'] }).without).toEqual([]);
  expect(changeCompanyForm(salla, { technologies: ['zid'] }).without).toEqual([]);
});

test('has no question without a tool', () => {
  expect(readCompanyQuery(open(''))).toBeNull();
  expect(readCompanyQuery(gulfStores)).toMatchObject({ includeUnknownCountry: true });
});

test.each([
  ['technologies=salla,zid&countries=gulf', 'Stores on Salla and Zid in the Gulf'],
  ['technologies=salla', 'Stores on Salla'],
  [
    'technologies=shopify&countries=sa,ae',
    'Stores on Shopify in Saudi Arabia and United Arab Emirates',
  ],
  [
    'technologies=salla,tabby&countries=mena',
    'Companies using Salla and Tabby in the Middle East and North Africa',
  ],
  [
    'technologies=salla,zid,youcan,shopify&countries=sa,ae,eg,ma',
    'Stores on 4 tools in 4 countries',
  ],
  ['', ''],
])('suggests a name for %s', (search, name) => {
  expect(suggestName(open(search))).toBe(name);
});

test('the suggested name says what is left out', () => {
  const salla = open('technologies=salla&countries=gulf');
  expect(suggestName({ ...salla, without: ['tabby'] })).toBe(
    'Stores on Salla without Tabby in the Gulf',
  );
  expect(suggestName({ ...salla, countries: [], without: ['tabby', 'tamara'] })).toBe(
    'Stores on Salla without Tabby or Tamara',
  );
});
