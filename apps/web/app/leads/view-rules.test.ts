import { emptyLeadView } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  changeColumn,
  changeOperator,
  dropColumn,
  listOperators,
  readRules,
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
  expect(listOperators({ kind: 'text' })).not.toContain('status_is');
  expect(listOperators({ kind: 'waterfall' })).toContain('status_is');
});

test('keeps the value while it still makes sense', () => {
  expect(changeOperator(rule, 'equals').value).toBe('acme');
  expect(changeOperator(rule, 'is_empty').value).toBe('');
  expect(changeOperator(rule, 'status_is').value).toBe('found');

  const status = changeOperator(rule, 'status_is');
  expect(changeColumn(status, { key: 1, kind: 'text' })).toEqual({
    id: 0,
    key: 1,
    operator: 'contains',
    value: '',
  });
  expect(changeColumn(status, { key: 5, kind: 'waterfall' })).toMatchObject({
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
