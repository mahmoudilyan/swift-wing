import { expect, test } from 'vitest';
import { chooseGroups } from './choose-groups.ts';

const groups = { app: 1, billing: 2, ads: 3 };

test('takes every group unless some are named', () => {
  expect(chooseGroups(groups, undefined)).toEqual([1, 2, 3]);
  expect(chooseGroups(groups, '')).toEqual([1, 2, 3]);
  expect(chooseGroups(groups, 'ads,billing')).toEqual([3, 2]);
});

test('refuses a group that does not exist, so that no test is left out silently', () => {
  expect(() => chooseGroups(groups, 'ads,list')).toThrow('Use app, billing, ads.');
  expect(() => chooseGroups(groups, 'toString')).toThrow('unknown group');
});
