import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { cleanPhoneText } from './clean-phone-text.ts';
import { createNumberReader, fewestDigitsWithCallingCode } from './create-number-reader.ts';
import type { NumberReader, ReadPhone } from './create-number-reader.ts';

export { readCountryCode } from './create-number-reader.ts';
export type { ReadPhone } from './create-number-reader.ts';
export type PhoneDetails = ReadPhone & { countries: string[] };

const fewestDigitsAfterZeros = { atStart: 3, inside: 8 };
const mostDigits = 17;
const mostExtraDigits = 4;
const longestRun = 7;
const oneNumber = /^([^\d+]*)(\+[ ()[\].\-_]*)?(\d(?:(?:[ ()[\].\-_]|(?<! )\/(?! ))*\d)*)\D*$/;
const numberParts = /(?:\+[ ()[\].\-_]*)?\d(?:[ ()[\].\-_]*\d)*/g;
const behindCounter = /^[1-9]\d?[ .)\]\-_/]+(\d.*)$/;
const withExtraDigits = /^(.*\d)\D*?(?: -|- |[([/])([^([/]*)$/;

function looksMadeUp(digits: string) {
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

export function isPlaceholderPhone(e164: string) {
  return looksMadeUp(e164) && looksMadeUp(parsePhoneNumberFromString(e164)?.nationalNumber ?? '');
}

function toDigits(text: string) {
  return text.replaceAll(/\D/g, '');
}

function readBareDigits(digits: string, { readAbroad }: NumberReader): ReadPhone | undefined {
  const phone = readAbroad(digits);
  if (digits.length >= fewestDigitsWithCallingCode || phone === undefined) {
    return phone;
  }
  return phone.e164 === null ? undefined : { e164: null, country: phone.country };
}

function readDigits(digits: string, reader: NumberReader) {
  return digits.startsWith('00')
    ? reader.readAbroad(digits.slice(2))
    : (reader.readAtHome(digits) ?? readBareDigits(digits, reader));
}

function readInside(digits: string, { readAbroad, readAtHome }: NumberReader) {
  if (digits.startsWith('00')) {
    const rest = digits.slice(2);
    return rest.length >= fewestDigitsAfterZeros.inside ? readAbroad(rest) : undefined;
  }
  if (digits.startsWith('0')) {
    return digits.length >= fewestDigitsAfterZeros.inside ? readAtHome(digits) : undefined;
  }
  return digits.length >= fewestDigitsWithCallingCode ? readAbroad(digits) : undefined;
}

function readAllInside(part: string, reader: NumberReader) {
  const groups = part.match(/\d+/g) ?? [];
  return groups.slice(1).map((_, index) => readInside(groups.slice(index + 1).join(''), reader));
}

function readPart(part: string, reader: NumberReader) {
  const digits = toDigits(part);
  if (part.startsWith('+') || digits.startsWith('00')) {
    const rest = digits.replace(/^00/, '');
    const isCode = part.startsWith('+') || rest.length >= fewestDigitsAfterZeros.atStart;
    const phone = isCode ? reader.readAbroad(rest) : undefined;
    return typeof phone?.e164 === 'string' ? [phone] : [phone, ...readAllInside(part, reader)];
  }
  const local = reader.readAtHome(digits);
  const isOnlyLocal = local !== undefined && digits.length < fewestDigitsWithCallingCode;
  return [
    local,
    isOnlyLocal ? undefined : readBareDigits(digits, reader),
    ...readAllInside(part, reader),
  ];
}

function readAllParts(text: string, reader: NumberReader) {
  const parts = text.match(numberParts) ?? [];
  const isSplit = parts.length > 1 && !text.includes('+');
  const joined = isSplit ? reader.readAtHome(toDigits(text)) : undefined;
  return [...parts.flatMap((part) => readPart(part, reader)), joined];
}

function readBehindCounter(label: string, run: string, reader: NumberReader) {
  const [, behind = ''] = behindCounter.exec(run) ?? [];
  const isCounter =
    behind.startsWith('0') ||
    (/\p{L}/u.test(label) && reader.readAtHome(toDigits(run)) === undefined);
  const phone = isCounter ? readDigits(toDigits(behind), reader) : undefined;
  return typeof phone?.e164 === 'string' ? phone : undefined;
}

function hasExtraDigits(run: string, readNumber: (digits: string) => ReadPhone | undefined) {
  const [, before = '', extra = ''] = withExtraDigits.exec(run) ?? [];
  const { length } = toDigits(extra);
  const isShort = length > 0 && length <= mostExtraDigits;
  return isShort && typeof readNumber(toDigits(before).replace(/^00/, ''))?.e164 === 'string';
}

function readRun(label: string, run: string, reader: NumberReader) {
  const digits = toDigits(run);
  const phone = readDigits(digits, reader);
  const behind = readBehindCounter(label, run, reader);
  if (behind !== undefined && behind.e164 !== phone?.e164) {
    return { e164: null, country: behind.country };
  }
  const isLocal = !digits.startsWith('00') && reader.readAtHome(digits) !== undefined;
  const isUnclear = hasExtraDigits(run, isLocal ? reader.readAtHome : reader.readAbroad);
  return phone && { e164: isUnclear ? null : phone.e164, country: phone.country };
}

function readNumber(text: string, reader: NumberReader): ReadPhone | undefined {
  const [, label = '', plus, run = ''] = oneNumber.exec(text) ?? [];
  const { length } = toDigits(run);
  if (length === 0 || length > mostDigits) {
    const phone = readAllParts(text, reader).find((part) => typeof part?.country === 'string');
    return phone && { e164: null, country: phone.country };
  }
  if (plus === undefined) {
    return readRun(label, run, reader);
  }
  const phone = reader.readAbroad(toDigits(run).replace(/^00/, ''));
  return phone && hasExtraDigits(run, reader.readAbroad) ? { ...phone, e164: null } : phone;
}

export function readPhoneDetails(value: string, homeCountry?: string | null): PhoneDetails {
  const text = cleanPhoneText(value);
  const reader = createNumberReader(homeCountry);
  const { e164, country } = readNumber(text, reader) ?? { e164: null, country: null };
  const countries = [country, ...readAllParts(text, reader).map((phone) => phone?.country)];
  return { e164, country, countries: [...new Set(countries.flatMap((found) => found ?? []))] };
}

export function readPhone(value: string, homeCountry?: string | null): ReadPhone | undefined {
  return readNumber(cleanPhoneText(value), createNumberReader(homeCountry));
}

export function readPhoneCountries(value: string, homeCountry?: string | null): string[] {
  return readPhoneDetails(value, homeCountry).countries;
}
