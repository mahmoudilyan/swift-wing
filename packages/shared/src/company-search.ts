import { z } from 'zod';
import { countries } from './countries.ts';
import { technologySchema } from './technology-catalog.ts';

export const maximumCompaniesAdded = 50_000;
export const companyPriceMicros = 2000;
export const maximumSearchedTechnologies = 10;
export const maximumSearchedCountries = 30;
export const seenWithinChoices = [30, 90, 180, 365] as const;
export const companyContacts = ['any', 'email', 'phone', 'email_or_phone'] as const;

const count = z.number().int().min(0);
const countryCode = z.enum(countries.map(({ code }) => code));

function sortUnique<Value extends string>(values: readonly Value[]) {
  return [...new Set(values)].toSorted();
}

export const companyQuerySchema = z
  .object({
    technologies: z
      .array(technologySchema)
      .min(1)
      .max(maximumSearchedTechnologies)
      .transform(sortUnique),
    match: z.enum(['any', 'all']),
    countries: z.array(countryCode).max(maximumSearchedCountries).transform(sortUnique),
    includeUnknownCountry: z.boolean(),
    seenWithinDays: z.literal(seenWithinChoices).default(180),
    contact: z.enum(companyContacts),
  })
  .transform((query) => ({
    ...query,
    match: query.technologies.length === 1 ? ('any' as const) : query.match,
  }));
export type CompanyQuery = z.output<typeof companyQuerySchema>;
export type CompanyContact = CompanyQuery['contact'];

export function writeCompanyQuery(query: CompanyQuery) {
  return JSON.stringify([
    sortUnique(query.technologies),
    query.match,
    sortUnique(query.countries),
    query.includeUnknownCountry,
    query.seenWithinDays,
    query.contact,
  ]);
}

export const companySearchRequestSchema = z.object({ query: companyQuerySchema });

export const foundCompanySchema = z.object({
  domain: z.string(),
  name: z.string(),
  country: z.string().nullable(),
  technologies: z.array(z.string()),
  hasEmail: z.boolean(),
  hasPhone: z.boolean(),
});
export type FoundCompany = z.output<typeof foundCompanySchema>;

export const companyPreviewSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('counting'), id: z.uuid() }),
  z.object({ status: z.literal('failed'), id: z.uuid() }),
  z.object({
    status: z.literal('done'),
    id: z.uuid(),
    matchCount: count,
    unknownCountryCount: count,
    isExact: z.boolean(),
    companies: z.array(foundCompanySchema),
  }),
]);
export type CompanyPreview = z.output<typeof companyPreviewSchema>;
