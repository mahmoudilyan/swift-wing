import { expect, test } from 'vitest';
import { findPinnedProgress, findStop } from './find-pinned-progress.ts';

test.each([
  { place: 'before the section', top: 300, progress: 0 },
  { place: 'at its start', top: 0, progress: 0 },
  { place: 'half way through', top: -675, progress: 0.5 },
  { place: 'at its end', top: -1350, progress: 1 },
  { place: 'after the section', top: -4000, progress: 1 },
])('progress is $progress $place', ({ top, progress }) => {
  expect(findPinnedProgress({ top, height: 2250, viewport: 900 })).toBeCloseTo(progress);
});

test('a section as tall as the window has no progress', () => {
  expect(findPinnedProgress({ top: -100, height: 900, viewport: 900 })).toBe(0);
});

test.each([
  [0, 0],
  [0.249, 0],
  [0.25, 1],
  [0.499, 1],
  [0.5, 2],
  [0.75, 3],
  [1, 3],
])('progress %d is stop %d', (progress, stop) => {
  expect(findStop(progress, [0.25, 0.5, 0.75])).toBe(stop);
});
