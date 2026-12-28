import { emptyLeadView } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  countSelected,
  isSelected,
  noSelection,
  selectView,
  setSelected,
  writeSelection,
} from './selection.ts';

test('ticks and unticks single leads', () => {
  const two = setSelected(noSelection, ['a', 'b'], true);
  const one = setSelected(two, ['a'], false);

  expect(countSelected(two, 120)).toBe(2);
  expect(isSelected(one, 'a')).toBe(false);
  expect(writeSelection(one)).toEqual({ kind: 'rows', rowIds: ['b'] });
  expect(countSelected(noSelection, 120)).toBe(0);
});

test('a whole view is written without the ids of its leads', () => {
  const view = { ...emptyLeadView, search: 'freight' };
  const all = selectView(view);
  const most = setSelected(all, ['a', 'b'], false);

  expect(countSelected(all, 50_000)).toBe(50_000);
  expect(countSelected(most, 50_000)).toBe(49_998);
  expect(isSelected(most, 'a')).toBe(false);
  expect(isSelected(most, 'c')).toBe(true);
  expect(writeSelection(setSelected(most, ['b'], true))).toEqual({
    kind: 'view',
    view,
    exceptRowIds: ['a'],
  });
});
