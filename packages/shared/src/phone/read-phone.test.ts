import { describe, expect, test } from 'vitest';
import { isPlaceholderPhone, readPhone } from './read-phone.ts';

const riyadh = { e164: '+966500000101', country: 'SA' };

describe('a number with its calling code', () => {
  test.each([
    '+966 50 000 0101',
    '00966500000101',
    '966500000101',
    '+966 (0)50 000 0101',
    '(00966) 50 000 0101',
    'Tel: +966 50 000 0101',
    '\u200E+966 50 000 0101\u200F',
    '966500000101+',
    '＋966 50 000 0101',
    '+٩٦٦ ٥٠ ٠٠٠ ٠١٠١',
    '٠٠٩٦٦٥٠٠٠٠٠١٠١',
    '٩٦٦٥٠٠٠٠٠١٠١',
    '+966 50 000 0101 ext. 12',
    '00966 50 000 0101 x12',
  ])('%j is read in any home country', (value) => {
    for (const home of ['US', 'BR', 'SA', null, undefined]) {
      expect(readPhone(value, home)).toEqual(riyadh);
    }
  });

  test.each([
    ['+1 787 555 0123', '+17875550123', 'PR'],
    ['+1 647 555 0123', '+16475550123', 'CA'],
    ['+44 20 7946 0018', '+442079460018', 'GB'],
    ['+800 1234 5678', '+80012345678', null],
  ])('%j belongs to its own country', (value, e164, country) => {
    expect(readPhone(value, 'US')).toEqual({ e164, country });
  });
});

describe('a number that can not be sent', () => {
  test.each([
    ['+966 50 000', 'SA'],
    ['00966 50 000', 'SA'],
    ['96650000010', 'SA'],
    ['+966 5', 'SA'],
    ['+966', 'SA'],
    ['+44 20 7946', 'GB'],
    ['+39 333', 'IT'],
    ['+7 999', 'RU'],
    ['+1 787 555', 'PR'],
    ['+1 555 987 6543', 'US'],
  ])('%j still says its country', (value, country) => {
    expect(readPhone(value, 'US')).toEqual({ e164: null, country });
  });

  test.each(['0500000101', '12', '5551234', '', ' ', 'n/a', 'call me', '+', '00', '+999 123'])(
    '%j says nothing',
    (value) => {
      expect(readPhone(value, 'US')).toBeUndefined();
    },
  );
});

describe('a number without a calling code', () => {
  test.each([
    ['11987654321', 'BR', '+5511987654321', 'BR'],
    ['0500000101', 'SA', '+966500000101', 'SA'],
    ['٠٥٠ ٠٠٠ ٠١٠١', 'SA', '+966500000101', 'SA'],
    ['۰۵۰۰۰۰۰۱۰۱', 'SA', '+966500000101', 'SA'],
    ['030 123456', ' de ', '+4930123456', 'DE'],
    ['(800) 555-0100', 'US', '+18005550100', 'US'],
    ['787 555 0123', 'US', '+17875550123', 'PR'],
    ['0500000101 x12', 'SA', '+966500000101', 'SA'],
  ])('%j is read in the home country %j', (value, home, e164, country) => {
    expect(readPhone(value, home)).toEqual({ e164, country });
  });

  test.each([undefined, null, '', 'Germany'])('needs a home country, not %j', (home) => {
    expect(readPhone('030 123456', home)).toBeUndefined();
  });

  test('of ten digits or fewer may point to a country, but is not sent there', () => {
    expect(readPhone('4520123456', 'US')).toEqual({ e164: null, country: 'DK' });
    expect(readPhone('+4520123456', 'US')).toEqual({ e164: '+4520123456', country: 'DK' });
  });
});

test.each([
  ['+966500000000', true],
  ['+966123456789', true],
  ['+5511987654321', true],
  ['+966500000101', false],
  ['+12345670189', false],
])('%j looks made up: %j', (e164, expected) => {
  expect(isPlaceholderPhone(e164)).toBe(expected);
});
