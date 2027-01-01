import {
  getCountries,
  parseIncompletePhoneNumber,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';
import metadata from 'libphonenumber-js/min/metadata';

export type ReadPhone = { e164: string | null; country: string | null };

const homeCountries = new Map<string, CountryCode>(getCountries().map((code) => [code, code]));
const mainCountries = new Map<string, string | undefined>(
  Object.entries(metadata.country_calling_codes).map(([code, [country]]) => [code, country]),
);
const callingCodeLengths = [1, 2, 3];
const fewestDigitsWithCallingCode = 11;
const longestRun = 7;

export function isPlaceholderPhone(e164: string) {
  const digits = parsePhoneNumberFromString(e164)?.nationalNumber ?? '';
  if (/(\d)\1{5}/.test(digits)) {
    return true;
  }
  return [1, -1].some((step) => {
    let length = 1;
    for (let index = 1; index < digits.length; index += 1) {
      length = Number(digits[index]) - Number(digits[index - 1]) === step ? length + 1 : 1;
      if (length >= longestRun) {
        return true;
      }
    }
    return false;
  });
}

function findMainCountry(digits: string) {
  return callingCodeLengths
    .map((length) => mainCountries.get(digits.slice(0, length)))
    .find((country) => country !== undefined);
}

function readInternational(value: string, digits: string): ReadPhone | undefined {
  const phone =
    parsePhoneNumberFromString(`+${value.trim().replace(/^(?:\+|00)/, '')}`, { extract: false }) ??
    parsePhoneNumberFromString(`+${digits}`, { extract: false });
  const e164 = phone?.isValid() === true ? phone.number : null;
  const country = phone?.country ?? findMainCountry(digits) ?? null;
  return e164 === null && country === null ? undefined : { e164, country };
}

function readAtHome(value: string, digits: string, home: CountryCode): ReadPhone | undefined {
  const options = { defaultCountry: home, extract: false };
  const phone =
    parsePhoneNumberFromString(value, options) ?? parsePhoneNumberFromString(digits, options);
  return phone?.isValid() === true
    ? { e164: phone.number, country: phone.country ?? home }
    : undefined;
}

function readBareDigits(value: string, digits: string): ReadPhone | undefined {
  const phone = readInternational(value, digits);
  if (digits.length >= fewestDigitsWithCallingCode || phone === undefined) {
    return phone;
  }
  return phone.e164 === null ? undefined : { e164: null, country: phone.country };
}

export function readPhone(value: string, homeCountry?: string | null): ReadPhone | undefined {
  const text = value.replaceAll('＋', '+');
  const digits = parseIncompletePhoneNumber(text);
  const [prefix] = /^(?:\+|00)/.exec(digits) ?? [];
  if (prefix !== undefined) {
    return readInternational(text, digits.slice(prefix.length));
  }
  const home = homeCountries.get(homeCountry?.trim().toUpperCase() ?? '');
  return (home && readAtHome(text, digits, home)) ?? readBareDigits(text, digits);
}
