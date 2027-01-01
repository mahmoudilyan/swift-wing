import { expect, test } from 'vitest';
import {
  companyQuerySchema,
  countCompanies,
  isCountedBeforeChecks,
  writeCompanyQuery,
} from './company-search.ts';
import { addCompaniesSchema, createListSchema } from './list-contract.ts';

const query = {
  technologies: ['zid', 'salla', 'zid'],
  match: 'all',
  countries: ['SA', 'AE', 'SA'],
  includeUnknownCountry: true,
  contact: 'any',
};

test('the same search is written the same way', () => {
  const parsed = companyQuerySchema.parse(query);
  expect(parsed).toEqual({
    technologies: ['salla', 'zid'],
    without: [],
    match: 'all',
    countries: ['AE', 'SA'],
    includeUnknownCountry: true,
    seenWithinDays: 180,
    contact: 'any',
    needsProducts: false,
  });
  const other = companyQuerySchema.parse({
    ...query,
    technologies: ['salla', 'zid'],
    countries: ['SA', 'AE'],
  });
  expect(writeCompanyQuery(other)).toBe(writeCompanyQuery(parsed));
  expect(writeCompanyQuery({ ...parsed, seenWithinDays: 30 })).not.toBe(writeCompanyQuery(parsed));
  expect(companyQuerySchema.parse(parsed)).toEqual(parsed);
});

test('what the source is not asked for does not make another search', () => {
  const parsed = companyQuerySchema.parse({ ...query, technologies: ['salla'] });
  const other = { ...parsed, contact: 'email', without: ['tabby'], includeUnknownCountry: false };
  expect(writeCompanyQuery(companyQuerySchema.parse(other))).toBe(writeCompanyQuery(parsed));
  const shops = companyQuerySchema.parse({ ...query, technologies: ['woocommerce'] });
  expect(writeCompanyQuery({ ...shops, needsProducts: true })).toBe(writeCompanyQuery(shops));
});

test('leaves out only what a home page would show', () => {
  const read = (change: object) => companyQuerySchema.safeParse({ ...query, ...change }).success;
  expect(read({ technologies: ['salla'], without: ['tabby', 'tamara', 'mispay'] })).toBe(true);
  expect(read({ technologies: ['salla', 'tabby'], without: ['tamara'] })).toBe(true);
  expect(read({ technologies: ['salla', 'zid'], match: 'any', without: ['tabby'] })).toBe(false);
  expect(read({ technologies: ['zid'], without: ['tabby'] })).toBe(false);
  expect(read({ technologies: ['salla'], without: ['zid'] })).toBe(false);
  expect(read({ technologies: ['salla', 'tabby'], without: ['tabby'] })).toBe(false);
});

test('counts companies without a country only when they are asked for', () => {
  const counts = { matchCount: 2345, unknownCountryCount: 6700 };
  expect(countCompanies({ includeUnknownCountry: true }, counts)).toBe(9045);
  expect(countCompanies({ includeUnknownCountry: false }, counts)).toBe(2345);
  const anywhere = { ...query, countries: [], includeUnknownCountry: false };
  expect(companyQuerySchema.parse(anywhere).includeUnknownCountry).toBe(true);
});

test('a count is a limit when the websites decide', () => {
  const read = (change: object) =>
    isCountedBeforeChecks(companyQuerySchema.parse({ ...query, ...change }));
  expect(read({})).toBe(false);
  expect(read({ contact: 'phone' })).toBe(true);
  expect(read({ technologies: ['salla'], without: ['tabby'] })).toBe(true);
  expect(read({ technologies: ['woocommerce'], needsProducts: true })).toBe(true);
});

test('asks for products only where WooCommerce is searched', () => {
  const read = (technologies: string[]) =>
    companyQuerySchema.parse({ ...query, technologies, needsProducts: true }).needsProducts;
  expect(read(['woocommerce'])).toBe(true);
  expect(read(['salla', 'woocommerce'])).toBe(true);
  expect(read(['salla', 'zid'])).toBe(false);
});

test('one technology leaves nothing to match', () => {
  const one = companyQuerySchema.parse({ ...query, technologies: ['salla'] });
  expect(one.match).toBe('any');
});

test.each([
  { technologies: [] },
  { technologies: ['unknown'] },
  { countries: ['XX'] },
  { countries: Array.from({ length: 31 }, () => 'SA') },
  { seenWithinDays: 7 },
  { contact: 'fax' },
])('refuses a search with %j', (change) => {
  expect(companyQuerySchema.safeParse({ ...query, ...change }).success).toBe(false);
});

test('a list of companies asks for a number of them', () => {
  const companies = {
    requestId: '0199C3B0-0000-7000-8000-000000000001',
    query,
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    companyCount: 50_000,
  };
  expect(addCompaniesSchema.parse(companies).requestId).toBe(companies.requestId.toLowerCase());
  expect(addCompaniesSchema.safeParse({ ...companies, companyCount: 50_001 }).success).toBe(false);
  expect(addCompaniesSchema.safeParse({ ...companies, companyCount: 0 }).success).toBe(false);
  const list = { ...companies, source: 'technology', name: 'Stores' };
  expect(createListSchema.parse(list)).toMatchObject({ source: 'technology', name: 'Stores' });
});
