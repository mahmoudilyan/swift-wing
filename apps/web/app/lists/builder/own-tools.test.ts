import type { Rule, RuleGroup } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { findOwnTools, suggestOwnTools } from './own-tools.ts';

function uses(values: string[], change: Partial<Rule> = {}): RuleGroup {
  const rule: Rule = {
    ...{ kind: 'rule', id: 'a', field: 'company_uses', operator: 'any_of', values },
    ...change,
  };
  return { kind: 'group', id: 'top', match: 'all', rules: [rule] };
}

test.each([
  ['storeep', ['Stores on Storeep']],
  [' Store', ['Stores on Storeep']],
  ['زد', ['Stores on Zid']],
  ['tabby', ['Companies using Tabby']],
  ['s', []],
  ['clay', []],
])('offers the companies behind %s', (typed, labels) => {
  expect(suggestOwnTools(typed).map(({ label }) => label)).toEqual(labels);
});

test('offers at most three', () => {
  expect(suggestOwnTools('pa').length).toBeLessThanOrEqual(3);
});

test('finds the tools a rule names in full', () => {
  expect(findOwnTools(uses(['storeep', 'Zid', 'Storeep', 'Clay']))).toEqual({
    slugs: ['storeep', 'zid'],
    label: 'Stores on Storeep or Zid',
  });
  expect(findOwnTools(uses(['Store']))).toBeNull();
  expect(findOwnTools(uses(['Storeep'], { operator: 'none_of' }))).toBeNull();
  expect(findOwnTools(uses(['Storeep'], { field: 'company' }))).toBeNull();
});
