import { z } from 'zod';
import { cleanCountryCode } from './ad-country-rules.ts';
import { countries } from './countries.ts';

const codes: ReadonlySet<string> = new Set(countries.map(({ code }) => code));

export const companyCountriesSchema = z
  .array(
    z
      .string()
      .transform((country) => cleanCountryCode(country) ?? '')
      .refine((code) => codes.has(code), 'Choose a country from the list.'),
  )
  .min(1, 'Choose at least one country.')
  .transform((chosen) => [...new Set(chosen)].toSorted());
