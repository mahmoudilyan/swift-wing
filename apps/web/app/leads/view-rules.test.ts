import { emptyLeadView } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  changeColumn,
  changeOperator,
  describeOrder,
  describeValueProblem,
  dropColumn,
  listOperators,
  readRules,
  startRule,
  writeRules,
} from './view-rules.ts';

const rule = { id: 0, key: 2, operator: 'contains', value: 'acme' } as const;

test('a rule without its value is not applied', () => {
  expect(
    writeRules([
      rule,
      { ...rule, value: '  ' },
      { ...rule, operator: 'is_empty', value: 'left over' },
    ]),
  ).toEqual([
    { key: 2, operator: 'contains', value: 'acme' },
    { key: 2, operator: 'is_empty', value: '' },
  ]);
});

test('only enriched columns can be filtered by status', () => {
  expect(listOperators({ kind: 'text', field: null })).not.toContain('status_is');
  expect(listOperators({ kind: 'waterfall', field: 'work_email' })).toContain('status_is');
});

test('keeps the value while it still makes sense', () => {
  expect(changeOperator(rule, 'equals').value).toBe('acme');
  expect(changeOperator(rule, 'is_empty').value).toBe('');
  expect(changeOperator(rule, 'status_is').value).toBe('found');

  const status = changeOperator(rule, 'status_is');
  expect(changeColumn(status, { key: 1, kind: 'text', field: 'name' })).toEqual({
    id: 0,
    key: 1,
    operator: 'contains',
    value: '',
  });
  expect(changeColumn(status, { key: 5, kind: 'waterfall', field: 'phone' })).toMatchObject({
    key: 5,
    operator: 'status_is',
    value: 'found',
  });
});

test('a view forgets a deleted column', () => {
  const [filter, other] = writeRules(
    readRules([
      { key: 2, operator: 'contains', value: 'acme' },
      { key: 3, operator: 'is_empty', value: '' },
    ]),
  );
  const filters = [filter, other].flatMap((found) => (found === undefined ? [] : [found]));
  const view = { ...emptyLeadView, filters, sort: { key: 2, direction: 'asc' as const } };

  expect(dropColumn(view, 2)).toEqual({ search: '', filters: [other], sort: null });
  expect(dropColumn(view, 9)).toEqual(view);
});

test('columns with numbers start with more than, and only take numbers', () => {
  const followers = { key: 3, kind: 'waterfall', field: 'instagram_followers' } as const;
  const started = startRule(0, followers);
  expect(started).toEqual({ id: 0, key: 3, operator: 'more_than', value: '' });
  expect(startRule(1, { key: 1, kind: 'text', field: 'name' }).operator).toBe('contains');
  expect(listOperators({ kind: 'text', field: 'name' })).not.toContain('more_than');

  const typed = (value: string) => ({ ...started, value });
  expect(describeValueProblem(typed(''))).toBeUndefined();
  expect(describeValueProblem(typed('10,000'))).toBeUndefined();
  expect(describeValueProblem(typed('many'))).toBe('Enter a number.');
  expect(writeRules([typed('many'), typed('10,000')])).toEqual([
    { key: 3, operator: 'more_than', value: '10,000' },
  ]);
});

test('columns with numbers are sorted by size, others by letter', () => {
  expect(describeOrder('instagram_followers').desc).toEqual({
    label: 'Largest first',
    action: 'Sort largest first',
  });
  expect(describeOrder('name').asc).toEqual({ label: 'A to Z', action: 'Sort A to Z' });
  expect(describeOrder(null)).toEqual(describeOrder('name'));
});
