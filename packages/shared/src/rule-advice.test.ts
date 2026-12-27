import { expect, test } from 'vitest';
import type { Rule, RuleGroup } from './list-rules.ts';
import { chooseAdvice, listRemovals } from './rule-advice.ts';

function rule(id: string): Rule {
  return { kind: 'rule', id, field: 'job_title', operator: 'any_of', values: ['CEO'] };
}

const rules: RuleGroup = {
  kind: 'group',
  id: 'top',
  match: 'all',
  rules: [
    rule('a'),
    { kind: 'group', id: 'any', match: 'any', rules: [rule('b'), rule('c')] },
    { kind: 'group', id: 'every', match: 'all', rules: [rule('d')] },
    { kind: 'group', id: 'both', match: 'all', rules: [rule('e'), rule('f')] },
  ],
};

test('takes out each rule, each rule of an all group, and each any group as a whole', () => {
  const removals = listRemovals(rules);

  expect(removals.map(({ kind, id }) => [kind, id])).toEqual([
    ['rule', 'a'],
    ['group', 'any'],
    ['rule', 'd'],
    ['rule', 'e'],
    ['rule', 'f'],
  ]);
  expect(removals[1]?.rules.rules.map(({ id }) => id)).toEqual(['a', 'every', 'both']);
  expect(removals[2]?.rules.rules.map(({ id }) => id)).toEqual(['a', 'any', 'both']);
  expect(removals[3]?.rules.rules.at(-1)).toMatchObject({ id: 'both', rules: [{ id: 'f' }] });
});

test('has nothing to take out of alternatives or of a single rule', () => {
  expect(listRemovals({ ...rules, match: 'any' })).toEqual([]);
  expect(listRemovals({ ...rules, rules: [rule('a')] })).toEqual([]);
});

test('names the first of the largest counts', () => {
  const counted = [
    { kind: 'rule' as const, id: 'a', count: 3 },
    { kind: 'group' as const, id: 'any', count: 9 },
    { kind: 'rule' as const, id: 'd', count: 9 },
  ];

  expect(chooseAdvice(rules, counted)).toEqual({ kind: 'group', id: 'any', countWithout: 9 });
  expect(chooseAdvice(rules, [{ kind: 'rule', id: 'a', count: 0 }])).toEqual({ kind: 'none' });
  expect(chooseAdvice(rules, [])).toEqual({ kind: 'none' });
  expect(chooseAdvice({ ...rules, rules: [rule('a')] }, [])).toEqual({ kind: 'only_rule' });
});
