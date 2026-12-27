import type { Rule, RuleGroup } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { askAbout, changeBuilder, findRoom, readAmount, startBuilder } from './builder-state.ts';
import type { BuilderState } from './builder-state.ts';
import { topGroupId } from './edit-rules.ts';

const match = { matchCount: 1864, isExact: true, people: [], advice: null, totalCount: null };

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
  expect(readAmount({ typedAmount: undefined }, null, 4347)).toBeNull();
  expect(readAmount({ typedAmount: undefined }, match, 4347)).toBe(500);
  expect(readAmount({ typedAmount: undefined }, match, 120)).toBe(120);
  expect(readAmount({ typedAmount: 40 }, match, 4347)).toBe(40);
  expect(readAmount({ typedAmount: null }, match, 4347)).toBeNull();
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
