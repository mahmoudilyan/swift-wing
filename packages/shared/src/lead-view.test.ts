import { expect, test } from 'vitest';
import { emptyLeadView, isEmptyLeadView, readLeadView, writeLeadView } from './lead-view.ts';
import type { LeadView } from './lead-view.ts';

function readBack(view: LeadView) {
  return readLeadView(new URLSearchParams(writeLeadView(view)));
}

test('a view survives the address bar', () => {
  const view: LeadView = {
    search: 'logistics & 50%',
    sort: { key: 3, direction: 'desc' },
    filters: [
      { key: 5, operator: 'contains', value: 'acme.example' },
      { key: 6, operator: 'is_empty', value: '' },
      { key: 7, operator: 'status_is', value: 'no_match' },
      { key: 8, operator: 'more_than', value: '10,000.5' },
    ],
  };

  expect(readBack(view).data).toEqual(view);
  expect(readBack(emptyLeadView).data).toEqual(emptyLeadView);
  expect(isEmptyLeadView(emptyLeadView)).toBe(true);
  expect(isEmptyLeadView(view)).toBe(false);
});

test.each([
  'sort=0.asc',
  'sort=3.up',
  'sort=name.asc',
  'filter=5.starts.a',
  'filter=5.status_is.lost',
  'filter=5.more_than.many',
  'filter=5.less_than.1.2.3',
  `q=${'a'.repeat(201)}`,
  Array.from({ length: 11 }, () => 'filter=1.is_empty').join('&'),
])('refuses %s', (query) => {
  expect(readLeadView(new URLSearchParams(query)).success).toBe(false);
});

test('drops characters Postgres cannot store', () => {
  expect(readLeadView(new URLSearchParams({ q: 'a\0b' })).data?.search).toBe('ab');
});
