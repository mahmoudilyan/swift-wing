import { expect, test } from 'vitest';
import { formatPrice } from './format-price.ts';

test('drops the cents only when they are zero', () => {
  expect(formatPrice(4900, 'usd')).toBe('$49');
  expect(formatPrice(1250, 'usd')).toBe('$12.50');
  expect(formatPrice(9677, 'usd')).toBe('$96.77');
  expect(formatPrice(0, 'usd')).toBe('$0');
});

test('keeps the cents of what was paid', () => {
  expect(formatPrice(14_900, 'usd', { showsCents: true })).toBe('$149.00');
});

test('knows how many decimals a currency has', () => {
  expect(formatPrice(500, 'jpy')).toBe('¥500');
  expect(formatPrice(500, 'jpy', { showsCents: true })).toBe('¥500');
  expect(formatPrice(4900, 'eur')).toBe('€49');
  expect(formatPrice(1500, 'kwd')).toBe('KWD\u00a01.500');
});
