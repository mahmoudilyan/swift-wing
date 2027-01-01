import type { Rule, RuleGroup } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { askAbout, changeBuilder, findRoom, readAmounts, startBuilder } from './builder-state.ts';
import type { BuilderState } from './builder-state.ts';
import { topGroupId } from './edit-rules.ts';

const match = {
  ...{ matchCount: 1864, isExact: true, people: [], advice: null },
  ...{ companyCount: null, totalCount: null },
};
const untouched = { typedAmount: undefined, typedCompanies: undefined };

function readRules(state: BuilderState) {
  return state.rules.people.rules.flatMap((item): Rule[] =>
    item.kind === 'group' ? item.rules : [item],
  );
}

function fillFirst(state: BuilderState, values: string[]) {
  const [rule] = readRules(state);
  return rule === undefined
    ? state
    : changeBuilder(state, { source: 'people', kind: 'change-rule', rule: { ...rule, values } });
}

test('keeps the rules of each source apart', () => {
  const state = fillFirst(startBuilder(), ['Owner']);

  expect(askAbout(state, 'people')).toMatchObject({
    source: 'people',
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    rules: { rules: [{ field: 'job_title', values: ['Owner'] }] },
  });
  expect(askAbout(state, 'leads')).toBeNull();
});

test('moves the focus to a new rule, and to the rule before one that was taken out', () => {
  const start = fillFirst(startBuilder(), ['Owner']);
  const added = changeBuilder(start, { source: 'people', kind: 'add-rule', groupId: topGroupId });
  const [first, second] = readRules(added);
  expect(added.focus).toEqual({ target: 'field', ruleId: second?.id });

  const takeOut = { source: 'people', kind: 'take-out' } as const;
  const shorter = changeBuilder(added, { ...takeOut, id: second?.id ?? '' });
  expect(shorter.focus).toEqual({ target: 'remove', ruleId: first?.id });
  const empty = changeBuilder(shorter, { ...takeOut, id: first?.id ?? '' });
  expect(empty.focus).toEqual({ target: 'add', ruleId: '' });
  expect(readRules(empty)).toMatchObject([{ field: 'job_title', values: [] }]);
});

test('moves the focus to the count after the advice was taken', () => {
  const start = changeBuilder(startBuilder(), { source: 'people', kind: 'add-group' });
  const id = readRules(start)[1]?.id ?? '';

  expect(
    changeBuilder(start, { source: 'people', kind: 'take-out', id, isAdvised: true }).focus,
  ).toEqual({ target: 'count', ruleId: '' });
});

test('suggests an amount until somebody types one', () => {
  const readAmount = (...facts: Parameters<typeof readAmounts>) => readAmounts(...facts).amount;
  expect(readAmount(untouched, null, 4347)).toBeNull();
  expect(readAmount(untouched, match, 4347)).toBe(500);
  expect(readAmount(untouched, match, 12)).toBe(120);
  expect(readAmount({ ...untouched, typedAmount: 40 }, match, 4347)).toBe(40);
  expect(readAmount({ ...untouched, typedAmount: null }, match, 4347)).toBeNull();
  expect(readAmounts({ ...untouched, typedCompanies: 7 }, match, 4347).companies).toBeNull();
});

test('suggests companies to look in, and ten people at each of them', () => {
  const through = { ...match, matchCount: 115, companyCount: 115 };

  expect(readAmounts(untouched, through, 4347)).toEqual({ companies: 20, amount: 200 });
  expect(readAmounts(untouched, through, 61)).toEqual({ companies: 10, amount: 100 });
  expect(readAmounts({ ...untouched, typedCompanies: 50 }, through, 260)).toEqual({
    companies: 50,
    amount: 100,
  });
  expect(readAmounts({ typedAmount: 5, typedCompanies: null }, through, 260)).toEqual({
    companies: null,
    amount: 5,
  });
});

test('stops offering rules and groups when there is no room', () => {
  const rule = (id: string): Rule => ({
    kind: 'rule',
    id,
    field: 'job_title',
    operator: 'any_of',
    values: [],
  });
  const fill = (count: number, prefix: string) =>
    Array.from({ length: count }, (_rule, index) => rule(`${prefix}${index}`));
  const top = (rules: RuleGroup['rules']): RuleGroup => ({
    kind: 'group',
    id: topGroupId,
    match: 'all',
    rules,
  });

  expect(findRoom(top(fill(1, 'a')))).toEqual({ canAddGroup: true, fullGroups: new Set() });
  expect(findRoom(top(fill(20, 'a')))).toEqual({
    canAddGroup: false,
    fullGroups: new Set([topGroupId]),
  });
  const groups = ['a', 'b', 'c', 'd', 'e'].map((id) => ({
    kind: 'group' as const,
    id,
    match: 'any' as const,
    rules: fill(1, id),
  }));
  expect(findRoom(top(groups)).canAddGroup).toBe(false);
});
