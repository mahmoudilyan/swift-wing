import { z } from 'zod';
import { cleanCountryCode } from './ad-country-rules.ts';
import { countries } from './countries.ts';

const names: ReadonlyMap<string, string> = new Map(countries.map(({ code, name }) => [code, name]));
const otherNames: ReadonlyMap<string, string> = new Map([
  ['EU', 'European Union'],
  ['XK', 'Kosovo'],
  ['AC', 'Ascension Island'],
  ['TA', 'Tristan da Cunha'],
]);
const sentence = new Intl.ListFormat('en-GB');

export function listCountryNames(codes: readonly string[]) {
  return sentence.format(codes.map((code) => names.get(code) ?? code));
}

export function nameCountry(code: string | null) {
  return code === null ? 'Not known' : (names.get(code) ?? otherNames.get(code) ?? code);
}

const countryListSchema = z.array(
  z
    .string()
    .transform((country) => cleanCountryCode(country) ?? '')
    .refine((code) => names.has(code), 'Choose a country from the list.'),
);

function sortCountries(chosen: readonly string[]) {
  return [...new Set(chosen)].toSorted();
}

export const countriesMissing = 'Choose at least one country.';

export const chosenCountriesSchema = countryListSchema.transform(sortCountries);

export const companyCountriesSchema = countryListSchema
  .min(1, countriesMissing)
  .transform(sortCountries);

export const companyAnswerSchema = z.object({
  countries: z.array(z.string()),
  givenByName: z.string(),
  givenAt: z.iso.datetime(),
});
export type CompanyAnswer = z.output<typeof companyAnswerSchema>;
