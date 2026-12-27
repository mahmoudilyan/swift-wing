import { createHash } from 'node:crypto';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';
import { isSupportedCountry } from 'libphonenumber-js';
import { z } from 'zod';
import type { LeadDetails, MatchDetails } from './ad-platform.ts';

export type MatchWays = { email: boolean; phone: boolean; nameAndCompany: boolean };

const emailSchema = z.email();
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
  const email = normalizeEmail(value);
  const at = email?.lastIndexOf('@') ?? -1;
  if (!email || !googleMailDomains.has(email.slice(at + 1))) return email;
  const name = email.slice(0, at).replace(/\+.*$/, '').replaceAll('.', '');
  return name === '' ? undefined : `${name}${email.slice(at)}`;
}

function readCountry(countryCode: string | undefined): CountryCode | undefined {
  const code = countryCode?.trim().toUpperCase();
  return code && isSupportedCountry(code) ? code : undefined;
}

export function normalizePhone(value: string | undefined, countryCode: string | undefined) {
  if (value === undefined) return undefined;
  const phone = parsePhoneNumberFromString(value, {
    ...countryOption(readCountry(countryCode)),
    extract: false,
  });
  return phone?.isPossible() ? phone.number : undefined;
}

function countryOption(country: CountryCode | undefined) {
  return country ? { defaultCountry: country } : {};
}

function clean(value: string | undefined) {
  return value?.trim().replace(/\s+/g, ' ') ?? '';
}

function shorten(value: string, length: number) {
  return Array.from(value).slice(0, length).join('').trim();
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
  const isTooLong = [name.firstName, name.lastName].some(
    (part) => Array.from(part).length > limits.name,
  );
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

function hashIfPresent(value: string | undefined) {
  return value === undefined ? undefined : hashDetail(value);
}

export function toLinkedinDetails({
  lead,
  memberId,
}: {
  lead: LeadDetails;
  memberId: string;
}): MatchDetails | undefined {
  const emailHash = hashIfPresent(normalizeEmail(lead.email));
  const nameAndCompany = readNameAndCompany(lead);
  if (!emailHash && !nameAndCompany) return undefined;
  return {
    memberId,
    emailHash,
    phoneHash: undefined,
    ...(nameAndCompany ?? noNameAndCompany),
  };
}

function toHashedDetails(memberId: string, email: string | undefined, phone: string | undefined) {
  if (email === undefined && phone === undefined) return undefined;
  return {
    memberId,
    emailHash: hashIfPresent(email),
    phoneHash: hashIfPresent(phone),
    ...noNameAndCompany,
  };
}

export function toMetaDetails({
  lead,
  memberId,
}: {
  lead: LeadDetails;
  memberId: string;
}): MatchDetails | undefined {
  const phone = normalizePhone(lead.phone, lead.countryCode)?.slice(1);
  return toHashedDetails(memberId, normalizeEmail(lead.email), phone);
}

export function toGoogleDetails({
  lead,
  memberId,
}: {
  lead: LeadDetails;
  memberId: string;
}): MatchDetails | undefined {
  const phone = normalizePhone(lead.phone, lead.countryCode);
  return toHashedDetails(memberId, normalizeGoogleEmail(lead.email), phone);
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

function hashNameAndCompany({ firstName, lastName, company }: MatchDetails) {
  if (!firstName || !lastName || !company) return undefined;
  return hashDetail(JSON.stringify([firstName, lastName, company]).toLowerCase());
}

export function readIdentifiers(details: MatchDetails): readonly string[] {
  return [details.emailHash, details.phoneHash, hashNameAndCompany(details)].filter(
    (identifier) => identifier !== undefined,
  );
}

export function readMemberKey(details: MatchDetails) {
  return readIdentifiers(details)[0];
}
