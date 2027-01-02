import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { expect, test } from 'vitest';
import { isAmericanNumber } from './is-american-number.ts';

const step = 7_919_117;
const firstNumber = 2_000_000_000;
const numbers = Array.from({ length: 20_000 }, (_, index) =>
  String(firstNumber + ((index * step) % (firstNumber * 4))),
);

function isAmericanInLibrary(digits: string) {
  const phone = parsePhoneNumberFromString(`+${digits}`, { extract: false });
  return phone?.isValid() === true && phone.country === 'US';
}

test('knows the same numbers as the library, in every area', () => {
  const given = numbers.map((national) => `1${national}`);
  const american = given.filter(isAmericanNumber);

  expect(american).toEqual(given.filter(isAmericanInLibrary));
  expect(american.length).toBeGreaterThan(1000);
});

test.each(['12127365000', '18005550100', '19002345678', '15002345678'])('knows %s', (digits) => {
  expect(isAmericanNumber(digits)).toBe(true);
  expect(isAmericanInLibrary(digits)).toBe(true);
});

test.each(['14165550123', '17875550123', '11212736500', '2127365000', '121273650000', ''])(
  'knows that %s is none',
  (digits) => {
    expect(isAmericanNumber(digits)).toBe(false);
    expect(isAmericanInLibrary(digits)).toBe(false);
  },
);
