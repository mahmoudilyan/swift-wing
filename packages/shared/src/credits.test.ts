import { expect, test } from 'vitest';
import {
  formatAverageCredits,
  formatCreditCount,
  formatCredits,
  toCredits,
  toMicros,
} from './credits.ts';

test.each([
  [0, 0, 10],
  [1, 1, 9],
  [999, 1, 9],
  [1000, 1, 9],
  [1001, 2, 8],
  [10_000, 10, 0],
  [12_500, 13, 0],
])('counts %d micros of a 10 credit allowance', (spentMicros, used, left) => {
  expect(toCredits({ spentMicros, allowanceMicros: 10_000 })).toEqual({ used, left });
});

test('never promises more than a broken allowance holds', () => {
  expect(toCredits({ spentMicros: 0, allowanceMicros: 1999 })).toEqual({ used: 0, left: 1 });
});

test('has nothing left to count without an allowance', () => {
  expect(toCredits({ spentMicros: 5500, allowanceMicros: null })).toEqual({ used: 6, left: null });
});

test.each([
  [0, '0 credits'],
  [1, '<1 credit'],
  [499, '<1 credit'],
  [500, '1 credit'],
  [1499, '1 credit'],
  [1500, '2 credits'],
  [4_347_000, '4,347 credits'],
])('formats %d micros that were spent', (micros, text) => {
  expect(formatCredits(micros)).toBe(text);
});

test.each([
  [0, '0 credits'],
  [1, '1 credit'],
  [14_001, '15 credits'],
])('rounds %d micros up when it is the most a thing can cost', (micros, text) => {
  expect(formatCredits(micros, 'most')).toBe(text);
});

test('formats a number for a column that names the unit itself', () => {
  expect(formatCreditCount(7000)).toBe('7');
  expect(formatCreditCount(200)).toBe('<1');
});

test('formats an average with one decimal', () => {
  expect(formatAverageCredits(6120)).toBe('6.1 credits');
  expect(formatAverageCredits(1000)).toBe('1.0 credits');
});

test('turns typed credits into micros', () => {
  expect(toMicros(500)).toBe(500_000);
});
