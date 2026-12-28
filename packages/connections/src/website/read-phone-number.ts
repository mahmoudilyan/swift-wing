import { getCountries, parsePhoneNumberFromString } from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';

export type PhoneNumber = { text: string; country: string | null };

const countryCodes = new Map<string, CountryCode>(getCountries().map((code) => [code, code]));
const longestRun = 7;

function isPlaceholder(digits: string) {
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

function toInternational(value: string) {
  const compact = value.replaceAll(/[^\d+]/g, '').replaceAll(/(?!^)\+/g, '');
  if (compact.startsWith('+')) {
    return compact;
  }
  if (compact.startsWith('00')) {
    return `+${compact.slice(2)}`;
  }
  return compact.startsWith('0') || compact.length < 11 ? undefined : `+${compact}`;
}

export function readPhoneNumber(value: string, homeCountry?: string | null) {
  const home = countryCodes.get(homeCountry ?? '');
  const international = toInternational(value);
  const phone =
    international === undefined
      ? home && parsePhoneNumberFromString(value, { defaultCountry: home, extract: false })
      : parsePhoneNumberFromString(international, { extract: false });
  if (phone?.isValid() !== true || isPlaceholder(phone.nationalNumber)) {
    return undefined;
  }
  return { text: phone.number, country: phone.country ?? null } satisfies PhoneNumber;
}
