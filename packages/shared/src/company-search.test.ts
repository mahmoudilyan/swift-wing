import { expect, test } from 'vitest';
import { companyQuerySchema, writeCompanyQuery } from './company-search.ts';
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
    match: 'all',
    countries: ['AE', 'SA'],
    includeUnknownCountry: true,
    seenWithinDays: 180,
    contact: 'any',
  });
  const other = companyQuerySchema.parse({
    ...query,
    technologies: ['salla', 'zid'],
    countries: ['SA', 'AE'],
  });
  expect(writeCompanyQuery(other)).toBe(writeCompanyQuery(parsed));
  expect(writeCompanyQuery({ ...parsed, contact: 'email' })).not.toBe(writeCompanyQuery(parsed));
  expect(companyQuerySchema.parse(parsed)).toEqual(parsed);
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
