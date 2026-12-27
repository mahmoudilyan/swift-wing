import { moveStep } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { describeAdding, describeMove, describePlace } from './describe-place.ts';
import { define, find, ifElse, wait } from './example-steps.ts';
import { findMostCredits } from './find-most-credits.ts';
import { findNextPlace } from './find-next-place.ts';

const names = { lists: [] };
const definition = define([
  find('email', 'work_email'),
  ifElse('fork', { yes: [wait('pause')], no: [] }),
]);
const underNo = { parentId: 'fork', branch: 'no', index: 0 } as const;

test('names a place by what comes before it', () => {
  const first = { parentId: null, branch: null, index: 0 } as const;
  expect(describePlace(definition, first, names)).toBe('After the start');
  expect(describePlace(definition, { ...first, index: 1 }, names)).toBe('After Find work email');
  expect(describePlace(definition, underNo, names)).toBe('First under No');
  expect(describeAdding(definition, first, names)).toBe('Add a step after the start');
  expect(describeAdding(definition, underNo, names)).toBe('Add the first step under No');
});

test('moves a step one place at a time through every path, and stops at the ends', () => {
  let current = definition;
  const seen: string[] = [];
  for (;;) {
    const place = findNextPlace(current, 'pause', 'down');
    if (place === undefined) {
      break;
    }
    current = moveStep(current, 'pause', place) ?? current;
    seen.push(describeMove(current, 'pause', names));
  }
  expect(seen).toEqual(['Wait moved. It now comes first under No.']);

  for (const words of ['after the start', 'after Find work email']) {
    const target = { parentId: null, branch: null, index: words === 'after the start' ? 0 : 1 };
    const moved = moveStep(definition, 'pause', { ...target, parentId: null, branch: null });
    expect(describeMove(moved ?? definition, 'pause', names)).toContain(words);
  }
  const up = findNextPlace(definition, 'pause', 'up');
  expect(up).toEqual({ parentId: null, branch: null, index: 1 });
});

test('an If / else never moves into its own paths', () => {
  expect(findNextPlace(definition, 'fork', 'down')).toBeUndefined();
  expect(findNextPlace(definition, 'fork', 'up')).toEqual({
    parentId: null,
    branch: null,
    index: 0,
  });
});

test('adds up the dearest way through', () => {
  const price = (priceMicros: number) => ({ priceMicros, exact: false, setUp: true });
  const prices = {
    work_email: price(9000),
    phone_number: price(15_000),
    company_domain: price(6000),
    job_title: price(4000),
  };
  const steps = [
    find('a', 'work_email'),
    ifElse('b', { yes: [find('c', 'work_email')], no: [find('d', 'phone_number')] }),
  ];
  expect(findMostCredits(steps, prices)).toBe(24_000);
  expect(findMostCredits([wait('a')], prices)).toBe(0);
});
