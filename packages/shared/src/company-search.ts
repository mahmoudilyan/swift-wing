import { z } from 'zod';
import { countries } from './countries.ts';
import type { StoreOrigin } from './detail-origins.ts';
import { listRuledOutTechnologies, technologySchema } from './technology-catalog.ts';

export const maximumCompaniesAdded = 50_000;
export const companyPriceMicros = 2000;
export const sellingCompanyPriceMicros = 10_000;
export const maximumSearchedTechnologies = 10;
export const maximumExcludedTechnologies = 5;
export const maximumSearchedCountries = 30;
export const fewestProducts = 5;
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
    without: z
      .array(technologySchema)
      .max(maximumExcludedTechnologies)
      .transform(sortUnique)
      .default([]),
    match: z.enum(['any', 'all']),
    countries: z.array(countryCode).max(maximumSearchedCountries).transform(sortUnique),
    includeUnknownCountry: z.boolean(),
    seenWithinDays: z.literal(seenWithinChoices).default(180),
    contact: z.enum(companyContacts),
    needsProducts: z.boolean().default(false),
  })
  .transform((query) => ({
    ...query,
    match: query.technologies.length === 1 ? ('any' as const) : query.match,
    includeUnknownCountry: query.includeUnknownCountry || query.countries.length === 0,
    needsProducts: query.needsProducts && query.technologies.includes('woocommerce'),
  }))
  .refine((query) => {
    const ruledOut = listRuledOutTechnologies(query);
    return query.without.every((slug) => ruledOut.includes(slug));
  }, 'A website of these companies does not show that a technology is missing.');
export type CompanyQuery = z.output<typeof companyQuerySchema>;
export type CompanyContact = CompanyQuery['contact'];

export function findCompanyPrice({ needsProducts }: Pick<CompanyQuery, 'needsProducts'>) {
  return needsProducts ? sellingCompanyPriceMicros : companyPriceMicros;
}

export function writeCompanyQuery(query: CompanyQuery) {
  return JSON.stringify([
    sortUnique(query.technologies),
    query.match,
    sortUnique(query.countries),
    query.seenWithinDays,
  ]);
}

export function countCompanies(
  { includeUnknownCountry }: Pick<CompanyQuery, 'includeUnknownCountry'>,
  { matchCount, unknownCountryCount }: { matchCount: number; unknownCountryCount: number },
) {
  return includeUnknownCountry ? matchCount + unknownCountryCount : matchCount;
}

export function isCountedBeforeChecks({ contact, needsProducts, without }: CompanyQuery) {
  return contact !== 'any' || needsProducts || without.length > 0;
}

export const companySearchRequestSchema = z.object({ query: companyQuerySchema });

export const foundCompanySchema = z.object({
  domain: z.string(),
  name: z.string(),
  country: z.string().nullable(),
  isCountryKnown: z.boolean(),
  technologies: z.array(z.string()),
  hasEmail: z.boolean(),
  hasPhone: z.boolean(),
  hasFewProducts: z.boolean().default(false),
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

export const companyTextColumns = ['Uses', 'Checked', 'WhatsApp', 'Instagram'] as const;
export type CompanyTextColumn = (typeof companyTextColumns)[number];

export type CheckedCompany = {
  domain: string;
  name: string;
  countryCode: string | null;
  email: string | null;
  phone: string | null;
  technologies: readonly string[];
  checkedOn: string | null;
  whatsapp: string | null;
  instagram: string | null;
  origins: Record<'country' | 'email' | 'phone', StoreOrigin | null>;
};
export const notConfirmed = 'Not confirmed';
