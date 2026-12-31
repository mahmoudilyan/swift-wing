import { expect, test } from 'vitest';
import {
  countPayable,
  formatCreditCount,
  formatCredits,
  roundCreditsDown,
  roundCreditsUp,
  toCredits,
  toMicros,
} from './credits.ts';

test.each([
  [0, 0, 10],
  [1, 0.1, 9.9],
  [1000, 0.1, 9.9],
  [1001, 0.2, 9.8],
  [97_000, 9.7, 0.3],
  [100_000, 10, 0],
  [125_000, 12.5, 0],
])('counts %d micros of a 10 credit allowance', (spentMicros, used, left) => {
  expect(toCredits({ spentMicros, allowanceMicros: 100_000 })).toEqual({ used, left });
});

test('never promises more than a broken allowance holds', () => {
  expect(toCredits({ spentMicros: 0, allowanceMicros: 1999 })).toEqual({ used: 0, left: 0.1 });
});

test('has nothing left to count without an allowance', () => {
  expect(toCredits({ spentMicros: 5500, allowanceMicros: null })).toEqual({
    used: 0.6,
    left: null,
  });
});

test('rounds to tenths of a credit', () => {
  expect(roundCreditsDown(29_999)).toBe(2.9);
  expect(roundCreditsUp(29_001)).toBe(3);
});

test.each([
  [0, '0 credits'],
  [1, '<0.1 credits'],
  [499, '<0.1 credits'],
  [990, '0.1 credits'],
  [2000, '0.2 credits'],
  [9400, '0.9 credits'],
  [10_000, '1 credit'],
  [14_500, '1.5 credits'],
  [43_470_000, '4,347 credits'],
  [12_345_000, '1,234.5 credits'],
])('formats %d micros that were spent', (micros, text) => {
  expect(formatCredits(micros)).toBe(text);
});

test.each([
  [0, '0 credits'],
  [1, '0.1 credits'],
  [9001, '1 credit'],
  [18_250, '1.9 credits'],
])('rounds %d micros up when it is the most a thing can cost', (micros, text) => {
  expect(formatCredits(micros, 'most')).toBe(text);
});

test('formats a number for a column that names the unit itself', () => {
  expect(formatCreditCount(70_000)).toBe('7');
  expect(formatCreditCount(200)).toBe('<0.1');
});

test('turns typed credits into micros', () => {
  expect(toMicros(50)).toBe(500_000);
  expect(toMicros(1.2)).toBe(12_000);
});

test.each([
  [0.6, 2000, 3],
  [0.3, 2000, 1],
  [100, 1000, 1000],
  [0, 1000, 0],
])('counts what %d credits pay for at %d micros each', (credits, priceMicros, count) => {
  expect(countPayable(credits, priceMicros)).toBe(count);
});
