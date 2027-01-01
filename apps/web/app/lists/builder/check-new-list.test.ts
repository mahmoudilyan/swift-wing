import { expect, test } from 'vitest';
import { findAmountProblem, findSizeProblem, suggestAmount } from './check-new-list.ts';

const exact = { isExact: true, matchCount: 214 };

test('starts with 500 people, or with fewer when there are fewer people or credits', () => {
  expect(suggestAmount({ match: { ...exact, matchCount: 1864 }, creditsLeft: 4347 })).toBe(500);
  expect(suggestAmount({ match: exact, creditsLeft: null })).toBe(214);
  expect(suggestAmount({ match: exact, creditsLeft: 9 })).toBe(90);
});

test.each<[number | null, Parameters<typeof findAmountProblem>[1], string | undefined]>([
  [214, { match: exact, creditsLeft: 21.4 }, undefined],
  [null, { match: exact, creditsLeft: 214 }, 'Enter how many people to add.'],
  [0, { match: exact, creditsLeft: null }, 'Enter how many people to add.'],
  [215, { match: exact, creditsLeft: null }, 'Only 214 people match.'],
  [2, { match: { ...exact, matchCount: 1 }, creditsLeft: null }, 'Only 1 person matches.'],
  [215, { match: { ...exact, isExact: false }, creditsLeft: null }, undefined],
  [
    5000,
    { match: { ...exact, matchCount: 9000 }, creditsLeft: 434.7 },
    'You have 434.7 credits left, enough for 4,347 people.',
  ],
  [2, { match: exact, creditsLeft: 0.1 }, 'You have 0.1 credits left, enough for 1 person.'],
  [0, { match: exact, creditsLeft: 0 }, 'You have 0 credits left.'],
  [
    10_001,
    { match: { ...exact, matchCount: 20_000 }, creditsLeft: null },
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
