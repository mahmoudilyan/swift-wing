import { expect, test } from 'vitest';
import { readCountriesForm } from './read-countries-form.ts';

function createForm(countries: string[], previous: string[]) {
  const form = new FormData();
  countries.forEach((country) => {
    form.append('country', country);
  });
  previous.forEach((country) => {
    form.append('previous', country);
  });
  return form;
}

test('reads the chosen countries and the answer they replace, and nothing else', () => {
  const form = createForm(['US', 'DE'], ['FR']);
  form.set('name', 'Renamed');
  form.set('hasWorkspace', 'true');

  expect(readCountriesForm(form)).toEqual({
    change: { companyCountries: { countries: ['DE', 'US'], previous: ['FR'] } },
  });
  expect(readCountriesForm(createForm(['US'], []))).toEqual({
    change: { companyCountries: { countries: ['US'], previous: null } },
  });
});

test('refuses an empty choice and an unknown country', () => {
  expect(readCountriesForm(createForm([], ['FR']))).toEqual({
    error: 'Choose at least one country.',
  });
  expect(readCountriesForm(createForm(['XX'], []))).toEqual({
    error: 'Choose a country from the list.',
  });
});
