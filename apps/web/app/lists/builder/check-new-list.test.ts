import { expect, test } from 'vitest';
import {
  findAmountProblem,
  findCompaniesProblem,
  findSizeProblem,
  hasTooFewForCompanies,
  suggestAmount,
} from './check-new-list.ts';

const exact = { companyCount: null, isExact: true, matchCount: 214 };
const through = { companyCount: 115, isExact: true, matchCount: 115 };

test('starts with 500 people, or with fewer when there are fewer people or credits', () => {
  expect(
    suggestAmount({ companies: null, match: { ...exact, matchCount: 1864 }, creditsLeft: 4347 }),
  ).toBe(500);
  expect(suggestAmount({ companies: null, match: exact, creditsLeft: null })).toBe(214);
  expect(suggestAmount({ companies: null, match: exact, creditsLeft: 9 })).toBe(90);
});

test.each<[number | null, Parameters<typeof findAmountProblem>[1], string | undefined]>([
  [214, { companies: null, match: exact, creditsLeft: 21.4 }, undefined],
  [null, { companies: null, match: exact, creditsLeft: 214 }, 'Enter how many people to add.'],
  [0, { companies: null, match: exact, creditsLeft: null }, 'Enter how many people to add.'],
  [215, { companies: null, match: exact, creditsLeft: null }, 'Only 214 people match.'],
  [
    2,
    { companies: null, match: { ...exact, matchCount: 1 }, creditsLeft: null },
    'Only 1 person matches.',
  ],
  [215, { companies: null, match: { ...exact, isExact: false }, creditsLeft: null }, undefined],
  [
    5000,
    { companies: null, match: { ...exact, matchCount: 9000 }, creditsLeft: 434.7 },
    'You have 434.7 credits left, enough for 4,347 people.',
  ],
  [
    2,
    { companies: null, match: exact, creditsLeft: 0.1 },
    'You have 0.1 credits left, enough for 1 person.',
  ],
  [0, { companies: null, match: exact, creditsLeft: 0 }, 'You have 0 credits left.'],
  [
    10_001,
    { companies: null, match: { ...exact, matchCount: 20_000 }, creditsLeft: null },
    'Add at most 10,000 people at a time.',
  ],
])('checks %s people: %#', (amount, wish, problem) => {
  expect(findAmountProblem(amount, wish)).toBe(problem);
});

test('a list of your leads has an upper size', () => {
  expect(findSizeProblem({ matchCount: 50_000 })).toBeUndefined();
  expect(findSizeProblem({ matchCount: 50_001 })).toBe(
    'A list holds at most 50,000 leads. Add a rule.',
  );
});

test.each<[number | null, number | null, string | undefined]>([
  [20, 100, undefined],
  [21, 100, 'You have 100 credits left, enough for 20 companies.'],
  [1, 4.9, 'You have 4.9 credits left.'],
  [2, 5, 'You have 5 credits left, enough for 1 company.'],
  [null, null, 'Enter how many companies to look in.'],
  [0, null, 'Enter how many companies to look in.'],
  [116, null, 'Only 115 companies match.'],
])('checks %s companies with %s credits', (companies, creditsLeft, problem) => {
  expect(findCompaniesProblem(companies, { match: through, creditsLeft })).toBe(problem);
});

test('checks the companies only when people are found through them', () => {
  const many = { ...through, companyCount: 5000 };
  const one = { ...through, companyCount: 1 };

  expect(findCompaniesProblem(null, { match: exact, creditsLeft: 0 })).toBeUndefined();
  expect(findCompaniesProblem(1001, { match: many, creditsLeft: null })).toBe(
    'Look in at most 1,000 companies at a time.',
  );
  expect(findCompaniesProblem(2, { match: one, creditsLeft: null })).toBe(
    'Only 1 company matches.',
  );
  expect(hasTooFewForCompanies(null, 4)).toBe(true);
  expect(hasTooFewForCompanies(1000, null)).toBe(false);
});

test.each<[number, number, string | undefined]>([
  [500, 150, undefined],
  [501, 150, 'After the companies you have 50 credits left, enough for 500 people.'],
  [2, 100.1, 'After the companies you have 0.1 credits left, enough for 1 person.'],
  [1, 100, 'After the companies you have 0 credits left.'],
])('checks %i people at 20 companies with %s credits', (amount, creditsLeft, problem) => {
  expect(findAmountProblem(amount, { companies: 20, match: through, creditsLeft })).toBe(problem);
});
