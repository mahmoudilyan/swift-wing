import { describe, expect, test } from 'vitest';
import {
  isPlaceholderPhone,
  readPhone,
  readPhoneCountries,
  readPhoneDetails,
} from './read-phone.ts';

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

describe('more digits than one number', () => {
  test.each([
    ['+49 30 123456 Durchwahl 12', 'US', 'DE'],
    ['+43 1 234567 DW 12', 'US', 'AT'],
    ['+55 11 3265 4321 ramal 2', 'US', 'BR'],
    ['(11) 3265-4321 ramal 2', 'BR', 'BR'],
    ['Office 2: 050 123 4567', 'SA', 'SA'],
    ['Office 2 050 123 4567', 'SA', 'SA'],
    ['Phone 1 00966500000101', 'US', 'SA'],
    ['Phone 3 966500000101', 'US', 'SA'],
    ['2 050 123 4567', 'SA', 'SA'],
    ['+49 30 123456 / 57', 'US', 'DE'],
    ['+49 30 123456, 57', 'US', 'DE'],
    ['+49 30 123456/57', 'US', 'DE'],
    ['+49 30 123456 - 12', 'US', 'DE'],
    ['+49 30 123456 – 12', 'US', 'DE'],
    ['+49 30 123456 (12)', 'US', 'DE'],
    ['+49 30 123456 [12] (office)', 'US', 'DE'],
    ['4930123456 (12)', 'US', 'DE'],
    ['030 123456 - 12', 'DE', 'DE'],
    ['(11) 3265-4321 - 2', 'BR', 'BR'],
    ['+966 50 000 0101 (WhatsApp) 2', 'US', 'SA'],
    ['+49 30 123456 +57', 'US', 'DE'],
    ['+49 30 123456\n57', 'US', 'DE'],
    ['+49 30 123456 / 57 ext 5', 'US', 'DE'],
    ['+12125550123 / +966500000101', 'DE', 'US'],
    ['info 24/7: +966500000101', 'US', 'SA'],
  ])('%j in %j is no number to send, but says %j', (value, home, country) => {
    expect(readPhone(value, home)).toEqual({ e164: null, country });
  });

  test.each([
    ['+49 30 123456 ext. 12', 'US', '+4930123456'],
    ['+49 30 123456 x12', 'US', '+4930123456'],
    ['(11) 3265-4321 ext 2', 'BR', '+551132654321'],
    ['966 050 123 4567', 'SA', '+966501234567'],
    ['Mobile: (11) 96123-4567', 'BR', '+5511961234567'],
    ['Mobile: 11 96123-4567', 'BR', '+5511961234567'],
    ['49 1512 3456789', 'DE', '+4915123456789'],
    ['383 43 201 234', 'XK', '+38343201234'],
    ['49 211 1234567', 'DE', '+492111234567'],
    ['(55) 99123-4567', 'BR', '+5555991234567'],
    ['5511961234567', 'BR', '+5511961234567'],
    ['+966 50 000 0101 (WhatsApp)', 'US', '+966500000101'],
    ['+966 50 000 0101 (KSA)', 'US', '+966500000101'],
    ['+966 50 000 0101 📱', 'US', '+966500000101'],
    ['050 123 4567 (mobile)', 'SA', '+966501234567'],
    ['(11) 96123-4567 (WhatsApp)', 'BR', '+5511961234567'],
    ['212-555-0123 (cell)', 'US', '+12125550123'],
    ['"+966500000101"', 'US', '+966500000101'],
    ['="+966500000101"', 'US', '+966500000101'],
    ['+966500000101,', 'US', '+966500000101'],
    ['+966500000101;', 'US', '+966500000101'],
    ['212/555/0123', 'US', '+12125550123'],
    ['030/123456', 'DE', '+4930123456'],
    ['+966/50/0000101', 'US', '+966500000101'],
    ['+966_50_000_0101', 'US', '+966500000101'],
    ['[+966] 500000101', 'US', '+966500000101'],
    ['(212) 555 - 0123', 'US', '+12125550123'],
    ['(435) 555 - 0123', 'US', '+14355550123'],
    ['+49 30 – 123456', 'US', '+4930123456'],
    ['+৯৬৬ ৫০ ০০০ ০১০১', 'US', '+966500000101'],
  ])('%j in %j is still one number', (value, home, e164) => {
    expect(readPhone(value, home)?.e164).toBe(e164);
  });
});

test('a very long text takes no long time', () => {
  const start = performance.now();
  expect(readPhone(`${'a'.repeat(50_000)} 1`, 'US')).toBeUndefined();
  expect(readPhoneCountries(`${' '.repeat(50_000)}5a`, 'US')).toEqual([]);
  expect(performance.now() - start).toBeLessThan(1000);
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

describe('every country a text points to', () => {
  test.each([
    ['966500000101', 'DE', ['SA']],
    ['201001234567', 'DE', ['EG']],
    ['+12125550123 / +966500000101', 'US', ['US', 'SA']],
    ['+12125550123 +966500000101', 'US', ['US', 'SA']],
    ['Phone 1 00966500000101', 'US', ['SA']],
    ['Phone 1 966500000101', 'US', ['SA']],
    ['info 24/7: +966500000101', 'US', ['SA']],
    ['Phone 2: +966500000101', 'US', ['SA']],
    ['Phone 2: 966500000101', 'US', ['SA']],
    ['0501234567 / +966501234567', 'US', ['SA']],
    ['(212) 555-0123 / 00966500000101', 'US', ['US', 'SA']],
    ['+966 50 000', 'US', ['SA']],
    ['+٩٦٦ ٥٠ ٠٠٠', 'US', ['SA']],
    ['0501234567', 'SA', ['SA']],
    ['4520123456', 'US', ['DK']],
    ['Office 2 050 123 4567', 'SA', ['SA']],
    ['0044', 'US', ['GB']],
  ])('%j in %j holds %j', (value, home, expected) => {
    const found = readPhoneCountries(value, home);
    expect(found).toEqual(expect.arrayContaining(expected));
    expect(new Set(found).size).toBe(found.length);
  });

  test.each([
    '+1 212 555 0123',
    '(212) 555-0123',
    '2125550123',
    '212.555.0123',
    '212/555/0044',
    '212 555 0044',
    '12125550123',
    '1 (212) 555-0123',
    '1-212-555-0123',
    '001 212 555 0123',
    'Cell: 212-555-0123 ext. 4420',
  ])('%j in the United States is only American', (value) => {
    expect(readPhoneCountries(value, 'US')).toEqual(['US']);
  });

  test('of an American number never include another calling code', () => {
    const others = Array.from({ length: 800 }, (_, index) => String(index + 200))
      .flatMap((area) => [`${area}5550123`, `${area} 555 0044`, `${area}-966-5000`])
      .filter((national) => readPhone(national, 'US')?.e164?.startsWith('+1') === true)
      .flatMap((national) => [national, `1${national}`, `1 ${national}`, `+1 ${national}`])
      .filter((value) => {
        const country = readPhone(value, 'US')?.country;
        return JSON.stringify(readPhoneCountries(value, 'US')) !== JSON.stringify([country]);
      });
    expect(others).toEqual([]);
  });

  test.each([
    ['966/500000101', 'US', ['SA']],
    ['0049/30/123456', 'US', ['DE']],
    ['2125550123/4155552671', 'US', ['US']],
    ['+966 50 000 0101 (WhatsApp)', 'US', ['SA']],
  ])('%j in %j holds exactly %j', (value, home, expected) => {
    expect(readPhoneCountries(value, home)).toEqual(expected);
  });

  test.each(['', 'n/a', 'call me', '12'])('are none in %j', (value) => {
    expect(readPhoneCountries(value, 'US')).toEqual([]);
  });
});

test('one reading holds what the two others give', () => {
  expect(readPhoneDetails('966500000101', 'DE')).toEqual({
    ...readPhone('966500000101', 'DE'),
    countries: readPhoneCountries('966500000101', 'DE'),
  });
  expect(readPhoneDetails('n/a', 'DE')).toEqual({ e164: null, country: null, countries: [] });
});
