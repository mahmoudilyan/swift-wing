import { createHash } from 'node:crypto';
import { getCountries, parsePhoneNumberFromString } from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';
import { z } from 'zod';
import type { LeadDetails, MatchDetails } from './ad-platform.ts';

export type MatchWays = { email: boolean; phone: boolean; nameAndCompany: boolean };

const emailSchema = z.email();
const countryCodes = new Map<string, CountryCode>(getCountries().map((code) => [code, code]));
const googleMailDomains = new Set(['gmail.com', 'googlemail.com']);
const readableEmail = /[^\s@]@[^\s@]/;
const limits = { name: 35, company: 50, jobTitle: 100 };

export function hashDetail(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function normalizeEmail(value: string | undefined) {
  const parsed = emailSchema.safeParse(value?.replace(/\s/g, '').toLowerCase());
  return parsed.success ? parsed.data : undefined;
}

export function normalizeGoogleEmail(value: string | undefined) {
  return toGoogleEmail(normalizeEmail(value));
}

function toGoogleEmail(email: string | undefined) {
  const at = email?.lastIndexOf('@') ?? -1;
  if (!email || !googleMailDomains.has(email.slice(at + 1))) return email;
  const name = email.slice(0, at).replace(/\+.*$/, '').replaceAll('.', '');
  return name === '' ? undefined : `${name}${email.slice(at)}`;
}

function readCountry(countryCode: string | undefined): CountryCode | undefined {
  return countryCodes.get(countryCode?.trim().toUpperCase() ?? '');
}

export function normalizePhone(value: string | undefined, countryCode: string | undefined) {
  if (value === undefined) return undefined;
  const country = readCountry(countryCode);
  const phone = parsePhoneNumberFromString(
    value,
    country ? { defaultCountry: country, extract: false } : { extract: false },
  );
  return phone?.isPossible() ? phone.number : undefined;
}

function clean(value: string | undefined) {
  return value?.trim().replace(/\s+/g, ' ') ?? '';
}

function isLongerThan(value: string, length: number) {
  return value.length > length && Array.from(value).length > length;
}

function shorten(value: string, length: number) {
  return isLongerThan(value, length)
    ? Array.from(value).slice(0, length).join('').trim()
    : value.trim();
}

export function splitPersonName(name: string | undefined) {
  const words = clean(name).split(' ');
  const lastName = words.pop() ?? '';
  const firstName = words.join(' ');
  return firstName === '' ? undefined : { firstName, lastName };
}

function cleanWithoutEmail(value: string | undefined) {
  const text = clean(value);
  return readableEmail.test(text) ? '' : text;
}

function readNameAndCompany(lead: LeadDetails) {
  const name = splitPersonName(cleanWithoutEmail(lead.name));
  const company = shorten(cleanWithoutEmail(lead.company), limits.company);
  if (!name || company === '') return undefined;
  const isTooLong = [name.firstName, name.lastName].some((part) => isLongerThan(part, limits.name));
  if (isTooLong) return undefined;
  return {
    ...name,
    company,
    jobTitle: shorten(cleanWithoutEmail(lead.jobTitle), limits.jobTitle) || undefined,
    countryCode: readCountry(lead.countryCode),
  };
}

const noNameAndCompany = {
  firstName: undefined,
  lastName: undefined,
  company: undefined,
  jobTitle: undefined,
  countryCode: undefined,
};

export type PlainDetails = {
  email: string | undefined;
  googleEmail: string | undefined;
  phone: string | undefined;
  nameAndCompany: ReturnType<typeof readNameAndCompany>;
};
type ChosenDetails = Omit<PlainDetails, 'googleEmail'>;
export type ChooseDetails = (plain: PlainDetails) => ChosenDetails;

export function readPlainDetails(lead: LeadDetails): PlainDetails {
  const email = normalizeEmail(lead.email);
  return {
    email,
    googleEmail: toGoogleEmail(email),
    phone: normalizePhone(lead.phone, lead.countryCode),
    nameAndCompany: readNameAndCompany(lead),
  };
}

export const chooseForLinkedin: ChooseDetails = ({ email, nameAndCompany }) => ({
  email,
  phone: undefined,
  nameAndCompany,
});

export const chooseForMeta: ChooseDetails = ({ email, phone }) => ({
  email,
  phone: phone?.slice(1),
  nameAndCompany: undefined,
});

export const chooseForGoogle: ChooseDetails = ({ googleEmail, phone }) => ({
  email: googleEmail,
  phone,
  nameAndCompany: undefined,
});

function hashIfPresent(value: string | undefined) {
  return value === undefined ? undefined : hashDetail(value);
}

function createHashedDetails(choose: ChooseDetails) {
  return ({
    lead,
    memberId,
  }: {
    lead: LeadDetails;
    memberId: string;
  }): MatchDetails | undefined => {
    const { email, phone, nameAndCompany } = choose(readPlainDetails(lead));
    if (email === undefined && phone === undefined && nameAndCompany === undefined) {
      return undefined;
    }
    return {
      memberId,
      emailHash: hashIfPresent(email),
      phoneHash: hashIfPresent(phone),
      ...(nameAndCompany ?? noNameAndCompany),
    };
  };
}

export const toLinkedinDetails = createHashedDetails(chooseForLinkedin);
export const toMetaDetails = createHashedDetails(chooseForMeta);
export const toGoogleDetails = createHashedDetails(chooseForGoogle);

export function readPlainKey({ email, phone, nameAndCompany }: ChosenDetails) {
  return email ?? phone ?? (nameAndCompany && joinNameAndCompany(nameAndCompany));
}

export function keepPlainWays(plain: PlainDetails, ways: MatchWays): PlainDetails {
  return {
    email: ways.email ? plain.email : undefined,
    googleEmail: ways.email ? plain.googleEmail : undefined,
    phone: ways.phone ? plain.phone : undefined,
    nameAndCompany: ways.nameAndCompany ? plain.nameAndCompany : undefined,
  };
}

export function keepMatchWays(lead: LeadDetails, ways: MatchWays): LeadDetails {
  return {
    name: ways.nameAndCompany ? lead.name : undefined,
    company: ways.nameAndCompany ? lead.company : undefined,
    jobTitle: ways.nameAndCompany ? lead.jobTitle : undefined,
    email: ways.email ? lead.email : undefined,
    phone: ways.phone ? lead.phone : undefined,
    countryCode: lead.countryCode,
  };
}

function joinNameAndCompany({
  firstName,
  lastName,
  company,
}: Record<'company' | 'firstName' | 'lastName', string>) {
  return JSON.stringify([firstName, lastName, company]).toLowerCase();
}

function hashNameAndCompany({ firstName, lastName, company }: MatchDetails) {
  if (!firstName || !lastName || !company) return undefined;
  return hashDetail(joinNameAndCompany({ firstName, lastName, company }));
}

export function readIdentifiers(details: MatchDetails): readonly string[] {
  return [details.emailHash, details.phoneHash, hashNameAndCompany(details)].filter(
    (identifier) => identifier !== undefined,
  );
}

export function readMemberKey(details: MatchDetails) {
  return details.emailHash ?? details.phoneHash ?? hashNameAndCompany(details);
}
