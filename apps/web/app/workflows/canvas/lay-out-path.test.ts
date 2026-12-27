import type { WorkflowStep } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { ifElse, wait } from '../example-steps.ts';
import { layOutPath } from './lay-out-path.ts';

const single: WorkflowStep[] = [wait('a'), wait('b')];

test('a path without If / else is one column', () => {
  expect(layOutPath(single)).toEqual({ width: 280, center: 140, fork: null });
  expect(layOutPath([]).width).toBe(280);
});

test('an If / else is as wide as its two paths and stands between them', () => {
  expect(layOutPath([wait('a'), ifElse('b', { yes: single })])).toMatchObject({
    width: 672,
    center: 336,
    fork: { yesCenter: 140, noCenter: 532 },
  });
});

test('a nested If / else moves the ones above it over the middle of their paths', () => {
  const layout = layOutPath([ifElse('a', { yes: [ifElse('b')], no: single })]);
  expect(layout).toMatchObject({ width: 1064, fork: { yesCenter: 336, noCenter: 924 } });
  expect(layout.center).toBe(630);
});
