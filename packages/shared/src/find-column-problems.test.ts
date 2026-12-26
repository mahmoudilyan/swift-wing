import { expect, test } from 'vitest';
import { findColumnProblems } from './find-column-problems.ts';

function findProblems(...names: string[]) {
  return Object.fromEntries(findColumnProblems(names.map((name, index) => ({ index, name }))));
}

test('accepts different names', () => {
  expect(findProblems('Name', 'Company')).toEqual({});
});

test.each(['', '   '])('asks for a name instead of %j', (name) => {
  expect(findProblems('Name', name)).toEqual({ 1: 'Enter a name or exclude this column.' });
});

test('flags every repeated name, ignoring case and outer spaces', () => {
  const problem = 'Another column has this name.';

  expect(findProblems('Email', 'Name', ' email ')).toEqual({ 0: problem, 2: problem });
});

test('limits the length of a name', () => {
  expect(findProblems('a'.repeat(200), 'b'.repeat(201))).toEqual({
    1: 'Use at most 200 characters.',
  });
});

test('reports the position of the column in the file', () => {
  expect(findColumnProblems([{ index: 7, name: '' }]).has(7)).toBe(true);
});
