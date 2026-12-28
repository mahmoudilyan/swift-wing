import { expect, test } from 'vitest';
import { findMove, headerRow, keepInside } from './find-move.ts';

const size = { rowCount: 120, columnCount: 7, pageRows: 20 };
const middle = { row: 50, column: 3 };

test.each([
  ['ArrowUp', false, middle, { row: 49, column: 3 }],
  ['ArrowDown', false, middle, { row: 51, column: 3 }],
  ['ArrowLeft', false, middle, { row: 50, column: 2 }],
  ['ArrowRight', false, middle, { row: 50, column: 4 }],
  ['Home', false, middle, { row: 50, column: 0 }],
  ['End', false, middle, { row: 50, column: 6 }],
  ['Home', true, middle, { row: 0, column: 0 }],
  ['End', true, middle, { row: 119, column: 6 }],
  ['PageUp', false, middle, { row: 30, column: 3 }],
  ['PageDown', false, middle, { row: 70, column: 3 }],
  ['ArrowUp', false, { row: 0, column: 3 }, { row: headerRow, column: 3 }],
  ['ArrowUp', false, { row: headerRow, column: 3 }, { row: headerRow, column: 3 }],
  ['ArrowDown', false, { row: 119, column: 3 }, { row: 119, column: 3 }],
  ['ArrowRight', false, { row: 1, column: 6 }, { row: 1, column: 6 }],
  ['PageUp', false, { row: 3, column: 3 }, { row: 0, column: 3 }],
])('%s with command %s moves from %j to %j', (key, isCommand, from, to) => {
  expect(findMove({ key, isCommand }, from, size)).toEqual(to);
});

test('other keys do not move', () => {
  expect(findMove({ key: 'a', isCommand: false }, middle, size)).toBeNull();
});

test('a place outside a smaller list moves back inside', () => {
  expect(keepInside({ row: 90, column: 9 }, { ...size, rowCount: 3 })).toEqual({
    row: 2,
    column: 6,
  });
  expect(keepInside(middle, { ...size, rowCount: 0 })).toEqual({ row: headerRow, column: 3 });
});
