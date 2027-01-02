import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';
import { isValidPhoneNumber } from 'libphonenumber-js/max';
import metadata from 'libphonenumber-js/min/metadata';
import { isAmericanNumber } from './is-american-number.ts';

export type ReadPhone = { e164: string | null; country: string | null };
export type NumberReader = ReturnType<typeof createNumberReader>;

export const fewestDigitsWithCallingCode = 11;
const homeCountries = new Map<string, CountryCode>(getCountries().map((code) => [code, code]));
const mainCountries = new Map<string, string | undefined>(
  Object.entries(metadata.country_calling_codes).map(([code, [country]]) => [code, country]),
);
const callingCodeLengths = [1, 2, 3];

export function readCountryCode(value: string | null | undefined) {
  return homeCountries.get(value?.trim().toUpperCase() ?? '');
}

function findMainCountry(digits: string) {
  return callingCodeLengths
    .map((length) => mainCountries.get(digits.slice(0, length)))
    .find((country) => country !== undefined);
}

function parseAbroad(digits: string): ReadPhone | undefined {
  if (isAmericanNumber(digits)) {
    return { e164: `+${digits}`, country: 'US' };
  }
  const phone = parsePhoneNumberFromString(`+${digits}`, { extract: false });
  const e164 = phone?.isValid() === true ? phone.number : null;
  const country = phone?.country ?? findMainCountry(digits) ?? null;
  return e164 === null && country === null ? undefined : { e164, country };
}

function hasHomeCode(digits: string, home: CountryCode) {
  return (
    digits.length >= fewestDigitsWithCallingCode &&
    digits.startsWith(getCountryCallingCode(home)) &&
    isValidPhoneNumber(`+${digits}`)
  );
}

function parseAtHome(digits: string, home: CountryCode): ReadPhone | undefined {
  const phone = parsePhoneNumberFromString(digits, { defaultCountry: home, extract: false });
  if (phone?.isValid() !== true) {
    return undefined;
  }
  return hasHomeCode(digits, home)
    ? parseAbroad(digits)
    : { e164: phone.number, country: phone.country ?? home };
}

function remember(parse: (digits: string) => ReadPhone | undefined) {
  const seen = new Map<string, ReadPhone | undefined>();
  return (digits: string) => {
    if (!seen.has(digits)) {
      seen.set(digits, parse(digits));
    }
    return seen.get(digits);
  };
}

export function createNumberReader(homeCountry: string | null | undefined) {
  const home = readCountryCode(homeCountry);
  return {
    readAbroad: remember(parseAbroad),
    readAtHome: remember((digits) => (home === undefined ? undefined : parseAtHome(digits, home))),
  };
}
