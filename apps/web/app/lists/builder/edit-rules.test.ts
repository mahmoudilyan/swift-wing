import type { Rule, RuleGroup } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  addGroup,
  addRule,
  changeField,
  changeOperator,
  changeRule,
  createRules,
  findIncompleteRules,
  keepCompleteRules,
  listFields,
  takeOut,
  toggleMatch,
  topGroupId,
} from './edit-rules.ts';

function rule(id: string, change: Partial<Rule> = {}): Rule {
  return { kind: 'rule', id, field: 'job_title', operator: 'any_of', values: ['Buyer'], ...change };
}

function group(...rules: RuleGroup['rules']): RuleGroup {
  return { kind: 'group', id: topGroupId, match: 'all', rules };
}

test('starts with one empty rule, and never repeats an ID', () => {
  const first = createRules();
  const second = addRule(first, topGroupId);
  const third = addGroup(second.rules);
  const fourth = addRule(third.rules, 'r3');

  expect(first).toEqual(group(rule('r1', { values: [] })));
  expect([second.ruleId, third.ruleId, fourth.ruleId]).toEqual(['r2', 'r4', 'r5']);
  expect(fourth.rules.rules[2]).toMatchObject({ kind: 'group', id: 'r3', match: 'any' });
  expect(addRule(takeOut(fourth.rules, 'r2'), topGroupId).ruleId).toBe('r6');
});

test('takes out a group with its last rule, and leaves one empty rule in the end', () => {
  const inner = { kind: 'group', id: 'r2', match: 'any', rules: [rule('r3')] } as const;
  const rules = group(rule('r1'), { ...inner, rules: [...inner.rules] });

  expect(takeOut(rules, 'r3')).toEqual(group(rule('r1')));
  expect(takeOut(rules, 'r2')).toEqual(group(rule('r1')));
  expect(takeOut(group(rule('r1')), 'r1')).toEqual(group(rule('r2', { values: [] })));
});

test('a new field keeps the comparison when it allows it, and drops the values', () => {
  const chosen = rule('r1', { operator: 'none_of' });

  expect(changeField(chosen, 'industry', 'people')).toEqual({
    ...chosen,
    field: 'industry',
    values: [],
  });
  expect(changeField(chosen, 'country', 'people').operator).toBe('any_of');
  expect(changeField(rule('r1', { from: 5 }), 'company_size', 'leads')).toEqual({
    kind: 'rule',
    id: 'r1',
    field: 'company_size',
    operator: 'between',
    values: [],
  });
});

test('a new comparison keeps only the numbers it uses', () => {
  const size = rule('r1', { field: 'company_size', operator: 'between', from: 5, to: 9 });

  expect(changeOperator(size, 'over')).toEqual({
    ...rule('r1'),
    ...size,
    operator: 'over',
    to: undefined,
  });
  expect(changeOperator(size, 'under').from).toBeUndefined();
  expect(changeOperator(rule('r1'), 'none_of').values).toEqual(['Buyer']);
});

test('the preview uses only complete rules', () => {
  const empty = rule('r2', { values: [] });
  const wrong = rule('r3', { field: 'company_size', operator: 'between', from: 9, to: 5 });
  const rules = group(rule('r1'), empty, {
    kind: 'group',
    id: 'r4',
    match: 'any',
    rules: [wrong],
  });

  expect(keepCompleteRules(rules, 'people')).toEqual(group(rule('r1')));
  expect(keepCompleteRules(createRules(), 'people')).toBeNull();
  expect([...findIncompleteRules(rules, 'people')]).toEqual([
    ['r2', 'Add at least one value.'],
    ['r3', 'Enter a number that is not below the first one.'],
  ]);
});

test('changes one rule or one group, wherever it is', () => {
  const inner = { kind: 'group' as const, id: 'r2', match: 'any' as const, rules: [rule('r3')] };
  const rules = group(rule('r1'), inner);

  expect(changeRule(rules, rule('r3', { values: ['Chef'] })).rules[1]).toMatchObject({
    rules: [{ values: ['Chef'] }],
  });
  expect(toggleMatch(rules, 'r2').rules[1]).toMatchObject({ match: 'all' });
  expect(toggleMatch(rules, topGroupId)).toEqual({ ...rules, match: 'any' });
});

test('offers only fields that the source can be searched by', () => {
  expect(listFields('people')).toEqual([
    'job_title',
    'company_domain',
    'country',
    'industry',
    'company_size',
    'company_uses',
  ]);
  expect(listFields('leads')).not.toContain('company_uses');
  expect(listFields('leads')).toContain('list');
});
