import { emptyLeadView } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { noSelection, setSelected } from '../selection.ts';
import { listScopes, writeScope } from './describe-scope.ts';

const list = {
  leadCount: 1200,
  matchCount: 1200,
  failedCount: 0,
  selectedCount: 0,
  view: emptyLeadView,
};

test('offers only the leads there are', () => {
  expect(listScopes(list)).toEqual([{ value: 'all', label: 'All 1,200 leads' }]);
  expect(
    listScopes({
      ...list,
      matchCount: 34,
      failedCount: 3,
      selectedCount: 1,
      view: { ...emptyLeadView, search: 'freight' },
    }).map(({ label }) => label),
  ).toEqual(['All 1,200 leads', '1 selected lead', '34 leads in this view', '3 failed leads']);
});

test('a sorted list is still every lead', () => {
  const view = { ...emptyLeadView, sort: { key: 1, direction: 'asc' as const } };

  expect(listScopes({ ...list, view })).toHaveLength(1);
});

test('writes the leads of a scope', () => {
  const selection = setSelected(noSelection, ['a'], true);

  expect(writeScope('all', selection, emptyLeadView)).toEqual({ kind: 'all' });
  expect(writeScope('failed', selection, emptyLeadView)).toEqual({ kind: 'failed' });
  expect(writeScope('selected', selection, emptyLeadView)).toEqual({
    kind: 'rows',
    rowIds: ['a'],
  });
  expect(writeScope('view', selection, emptyLeadView)).toEqual({
    kind: 'view',
    view: emptyLeadView,
    exceptRowIds: [],
  });
});
