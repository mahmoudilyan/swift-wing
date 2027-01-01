import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';
import { isValidPhoneNumber } from 'libphonenumber-js/max';
import metadata from 'libphonenumber-js/min/metadata';
import { cleanPhoneText } from './clean-phone-text.ts';

export type ReadPhone = { e164: string | null; country: string | null };

const homeCountries = new Map<string, CountryCode>(getCountries().map((code) => [code, code]));
const mainCountries = new Map<string, string | undefined>(
  Object.entries(metadata.country_calling_codes).map(([code, [country]]) => [code, country]),
);
const callingCodeLengths = [1, 2, 3];
const fewestDigitsWithCallingCode = 11;
const fewestDigitsAfterZeros = { atStart: 3, inside: 8 };
const longestRun = 7;
const oneNumber = /^[^\d+]*(?=[\d+]|$)\+?[\d ().-]*\+?$/;
const numberParts = /(?:\+[ ().-]*)?\d(?:[ ().-]*\d)*/g;
const counted = /^([^\d+]*)[1-9]\d?[ .)-]+(\d.*)$/;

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

function readAbroad(digits: string): ReadPhone | undefined {
  const phone = parsePhoneNumberFromString(`+${digits}`, { extract: false });
  const e164 = phone?.isValid() === true ? phone.number : null;
  const country = phone?.country ?? findMainCountry(digits) ?? null;
  return e164 === null && country === null ? undefined : { e164, country };
}

function readWithHomeCode(digits: string, home: CountryCode) {
  const isWithCode =
    digits.length >= fewestDigitsWithCallingCode &&
    digits.startsWith(getCountryCallingCode(home)) &&
    isValidPhoneNumber(`+${digits}`);
  return isWithCode ? readAbroad(digits) : undefined;
}

function readAtHome(digits: string, home: CountryCode | undefined): ReadPhone | undefined {
  if (home === undefined) {
    return undefined;
  }
  const phone = parsePhoneNumberFromString(digits, { defaultCountry: home, extract: false });
  return phone?.isValid() === true
    ? (readWithHomeCode(digits, home) ?? { e164: phone.number, country: phone.country ?? home })
    : undefined;
}

function readBareDigits(digits: string): ReadPhone | undefined {
  const phone = readAbroad(digits);
  if (digits.length >= fewestDigitsWithCallingCode || phone === undefined) {
    return phone;
  }
  return phone.e164 === null ? undefined : { e164: null, country: phone.country };
}

function readDigits(digits: string, home: CountryCode | undefined) {
  return digits.startsWith('00')
    ? readAbroad(digits.slice(2))
    : (readAtHome(digits, home) ?? readBareDigits(digits));
}

function toDigits(text: string) {
  return text.replaceAll(/\D/g, '');
}

function readInside(digits: string, home: CountryCode | undefined) {
  if (digits.startsWith('00')) {
    const rest = digits.slice(2);
    return rest.length >= fewestDigitsAfterZeros.inside ? readAbroad(rest) : undefined;
  }
  if (digits.startsWith('0')) {
    return digits.length >= fewestDigitsAfterZeros.inside ? readAtHome(digits, home) : undefined;
  }
  return digits.length >= fewestDigitsWithCallingCode ? readAbroad(digits) : undefined;
}

function readAllInside(part: string, home: CountryCode | undefined) {
  const groups = part.match(/\d+/g) ?? [];
  return groups.slice(1).map((_, index) => readInside(groups.slice(index + 1).join(''), home));
}

function readPart(part: string, home: CountryCode | undefined) {
  const digits = toDigits(part);
  const isForeign = part.startsWith('+') || digits.startsWith('00');
  if (isForeign) {
    const rest = digits.replace(/^00/, '');
    const isCode = part.startsWith('+') || rest.length >= fewestDigitsAfterZeros.atStart;
    const phone = isCode ? readAbroad(rest) : undefined;
    return typeof phone?.e164 === 'string' ? [phone] : [phone, ...readAllInside(part, home)];
  }
  const local = readAtHome(digits, home);
  const isOnlyLocal = local !== undefined && digits.length < fewestDigitsWithCallingCode;
  return [local, isOnlyLocal ? undefined : readBareDigits(digits), ...readAllInside(part, home)];
}

function findCountries(text: string, home: CountryCode | undefined) {
  const parts = text.match(numberParts) ?? [];
  const isSplit = parts.length > 1 && !text.includes('+');
  const joined = isSplit ? readAtHome(toDigits(text), home) : undefined;
  return [...parts.flatMap((part) => readPart(part, home)), joined].flatMap(
    (phone) => phone?.country ?? [],
  );
}

function readBehindCounter(text: string, home: CountryCode | undefined) {
  const [, label = '', behind = ''] = counted.exec(text) ?? [];
  const isCounter =
    behind.startsWith('0') ||
    (/\p{L}/u.test(label) && readAtHome(toDigits(text), home) === undefined);
  const phone = isCounter ? readDigits(toDigits(behind), home) : undefined;
  return typeof phone?.e164 === 'string' ? phone : undefined;
}

function readOneNumber(text: string, home: CountryCode | undefined): ReadPhone | undefined {
  const digits = toDigits(text);
  if (/^[^\d]*\+/.test(text)) {
    return readAbroad(digits.replace(/^00/, ''));
  }
  const phone = readDigits(digits, home);
  const other = readBehindCounter(text, home);
  return other === undefined || other.e164 === phone?.e164
    ? phone
    : { e164: null, country: other.country };
}

function readText(text: string, home: CountryCode | undefined): ReadPhone | undefined {
  if (oneNumber.test(text)) {
    return readOneNumber(text, home);
  }
  const [country] = findCountries(text, home);
  return country === undefined ? undefined : { e164: null, country };
}

export function readCountryCode(value: string | null | undefined) {
  return homeCountries.get(value?.trim().toUpperCase() ?? '');
}

export function readPhone(value: string, homeCountry?: string | null): ReadPhone | undefined {
  return readText(cleanPhoneText(value), readCountryCode(homeCountry));
}

export function readPhoneCountries(value: string, homeCountry?: string | null): string[] {
  const text = cleanPhoneText(value);
  const home = readCountryCode(homeCountry);
  const found = findCountries(text, home);
  return found.length > 0 ? [...new Set(found)] : [readText(text, home)?.country ?? []].flat();
}
