import { expect, test } from 'vitest';
import {
  countFilters,
  isNarrowed,
  readListView,
  readSort,
  sortBy,
  toggleFilter,
  writeListView,
} from './list-view.ts';

test.each([
  '',
  '?q=north+west',
  '?q=a&source=csv%2Clive&run=paused&sort=changed&direction=desc&page=2',
])('keeps the view %s in the address', (search) => {
  expect(writeListView(readListView(search))).toBe(search);
});

test('ignores what it does not know, and what does nothing', () => {
  const search = '?source=csv,ftp&run=lost&sort=color&direction=up&page=0&other=1';

  expect(writeListView(readListView(search))).toBe('?source=csv');
  expect(writeListView(readListView('?direction=asc&page=1'))).toBe('');
});

test('sorts names from A, everything else from the highest, and reverses on a second press', () => {
  const view = readListView('');

  expect(sortBy(view, 'name')).toEqual({ sort: 'name', direction: 'asc' });
  expect(sortBy(view, 'leads')).toEqual({ sort: 'leads', direction: 'desc' });
  expect(sortBy(readListView('?sort=leads'), 'leads')).toEqual({ sort: 'leads', direction: 'asc' });
  expect(sortBy(readListView('?sort=leads&direction=asc'), 'leads').direction).toBe('desc');
  expect(readSort(readListView('?sort=name'), 'name')).toBe('ascending');
  expect(readSort(readListView('?sort=name'), 'leads')).toBeUndefined();
});

test('counts ticked filters, and knows when lists are hidden', () => {
  const view = readListView('?source=csv,live&run=paused');

  expect(countFilters(view)).toBe(3);
  expect(isNarrowed(view)).toBe(true);
  expect(isNarrowed(readListView('?q=a'))).toBe(true);
  expect(isNarrowed(readListView('?sort=name&page=2'))).toBe(false);
  expect(toggleFilter(['csv', 'live'], 'csv', false)).toEqual(['live']);
  expect(toggleFilter(['live'], 'csv', true)).toEqual(['live', 'csv']);
});
