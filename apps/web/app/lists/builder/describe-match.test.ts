import type { Rule, RuleGroup, SearchAdvice } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  describeAdvice,
  describeCount,
  describeSettledMatch,
  describeWords,
} from './describe-match.ts';
import type { Match } from './describe-match.ts';

const person = { name: 'Annika Brandt', jobTitle: 'Plant manager', company: 'Falkenrath Karton' };

function match(matchCount: number, shown: number, change: Partial<Match> = {}): Match {
  return {
    matchCount,
    isExact: true,
    totalCount: null,
    companyCount: null,
    people: Array.from({ length: shown }, () => person),
    advice: null,
    ...change,
  };
}

test.each<[Match, 'people' | 'leads', string]>([
  [match(1864, 14), 'people', 'people match. The first 14 are below.'],
  [match(8, 8), 'people', 'people match. All of them are below.'],
  [match(1, 1), 'people', 'person matches.'],
  [match(20, 0), 'people', 'people match.'],
  [match(20, 1), 'people', 'people match. The first one is below.'],
  [match(0, 0), 'people', 'people match'],
  [match(188, 10, { totalCount: 2826 }), 'leads', 'of 2,826 leads match. The first 10 are below.'],
  [match(1, 1, { totalCount: 1 }), 'leads', 'of 1 lead matches.'],
  [match(0, 0, { totalCount: 2826 }), 'leads', 'leads match'],
  [
    match(115, 14, { companyCount: 115 }),
    'people',
    'companies match. 14 people at the first one are below.',
  ],
  [
    match(2, 1, { companyCount: 2 }),
    'people',
    'companies match. One person at the first one is below.',
  ],
  [match(1, 0, { companyCount: 1 }), 'people', 'company matches.'],
])('says how many match, and how many are shown: %#', (found, source, words) => {
  expect(describeWords(found, source)).toBe(words);
});

test('counts companies when people are found through them', () => {
  const through = match(115, 14, { companyCount: 115 });

  expect(describeSettledMatch(through, null, 'people')).toBe('115 companies match');
});

test('says when a count is not exact', () => {
  expect(describeCount(match(1864, 14))).toBe('1,864');
  expect(describeCount(match(1864, 14, { isExact: false }))).toBe('About 1,864');
});

const size: Rule = {
  kind: 'rule',
  id: 'r5',
  field: 'company_size',
  operator: 'between',
  values: [],
  from: 20_000,
  to: 50_000,
};
const industry: Rule = {
  kind: 'rule',
  id: 'r3',
  field: 'industry',
  operator: 'any_of',
  values: ['Machinery'],
};
const uses: Rule = { ...industry, id: 'r4', field: 'company_uses' };
const rules: RuleGroup = {
  kind: 'group',
  id: 'top',
  match: 'all',
  rules: [{ kind: 'group', id: 'r2', match: 'any', rules: [industry, uses] }, size],
};
const guilty: SearchAdvice = { kind: 'rule', id: 'r5', countWithout: 214 };

test('names the rule that leaves nobody', () => {
  const advice = describeAdvice(guilty, { rules, source: 'people' });

  expect(advice).toEqual({
    title: 'Company size leaves nobody',
    text: 'Without that rule, 214 people match. Take it out, or try a smaller size.',
    removal: { id: 'r5', label: 'Take out Company size' },
  });
  expect(describeSettledMatch(match(0, 0), advice, 'people')).toBe(
    '0 people match. Company size leaves nobody. Without that rule, 214 people match. Take it out, or try a smaller size.',
  );
  const small = { ...rules, rules: [{ ...size, operator: 'under' as const }] };
  expect(describeAdvice(guilty, { rules: small, source: 'leads' })?.text).toBe(
    'Without that rule, 214 leads match. Take it out, or try a bigger size.',
  );
});

test('names the group that leaves nobody', () => {
  const advice = { kind: 'group', id: 'r2', countWithout: 1 } as const;

  expect(describeAdvice(advice, { rules, source: 'people' })).toEqual({
    title: 'Industry or Company uses leaves nobody',
    text: 'Without that group, 1 person matches. Take it out, or try other values.',
    removal: { id: 'r2', label: 'Take out the group' },
  });
});

test('gives other advice when no single rule is to blame', () => {
  const only = { ...rules, rules: [industry] };

  expect(describeAdvice({ kind: 'only_rule' }, { rules: only, source: 'people' })).toEqual({
    title: 'Industry matches nobody',
    text: 'Check the spelling, or try another value.',
    removal: null,
  });
  expect(describeAdvice({ kind: 'none' }, { rules, source: 'people' })?.title).toBe(
    'These rules leave nobody',
  );
  expect(describeAdvice(null, { rules, source: 'people' })).toBeNull();
  expect(describeAdvice({ ...guilty, id: 'gone' }, { rules, source: 'people' })).toBeNull();
});
