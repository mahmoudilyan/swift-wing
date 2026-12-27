import { emptyLeadView } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { isSameView, readView, writeQuery } from './list-address.ts';

const view = {
  search: 'logistics',
  sort: { key: 3, direction: 'asc' },
  filters: [{ key: 5, operator: 'contains', value: 'a.b & c' }],
} as const;

test('keeps the view of a list in its address, next to other parameters', () => {
  const query = writeQuery({ ...view, filters: [...view.filters] }, { column: '7' });

  expect(query).toBe('?q=logistics&sort=3.asc&filter=5.contains.a.b+%26+c&column=7');
  expect(readView(new URLSearchParams(query))).toEqual(view);
  expect(writeQuery(emptyLeadView)).toBe('');
});

test('an address that makes no sense shows the whole list', () => {
  expect(readView(new URLSearchParams('sort=x.up'))).toEqual(emptyLeadView);
});

test('tells two views apart', () => {
  expect(isSameView(emptyLeadView, { ...emptyLeadView })).toBe(true);
  expect(isSameView(emptyLeadView, { ...emptyLeadView, search: 'a' })).toBe(false);
});
