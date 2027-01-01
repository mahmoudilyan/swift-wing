import { hash } from 'node:crypto';
import { toGoogleEmail } from '@swift-wing/shared';
import { readCountryCode, readPhone } from '@swift-wing/shared/phone';
import { z } from 'zod';
import type { LeadDetails, MatchDetails } from './ad-platform.ts';

const emailSchema = z.email();
const readableEmail = /[^\s@]@[^\s@]/;
const limits = { name: 35, company: 50, jobTitle: 100 };

export function hashDetail(value: string) {
  return hash('sha256', value, 'hex');
}

export function normalizeEmail(value: string | undefined) {
  const parsed = emailSchema.safeParse(value?.replace(/\s/g, '').toLowerCase());
  return parsed.success ? parsed.data : undefined;
}

function readGoogleEmail(email: string | undefined) {
  return email === undefined ? undefined : toGoogleEmail(email);
}

export function normalizeGoogleEmail(value: string | undefined) {
  return readGoogleEmail(normalizeEmail(value));
}

export function normalizePhone(value: string | undefined, countryCode: string | undefined) {
  return value === undefined ? undefined : (readPhone(value, countryCode)?.e164 ?? undefined);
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

function readNameAndCompany(lead: Omit<LeadDetails, 'phone'>) {
  const name = splitPersonName(cleanWithoutEmail(lead.name));
  const company = shorten(cleanWithoutEmail(lead.company), limits.company);
  if (!name || company === '') return undefined;
  const isTooLong = [name.firstName, name.lastName].some((part) => isLongerThan(part, limits.name));
  if (isTooLong) return undefined;
  return {
    ...name,
    company,
    jobTitle: shorten(cleanWithoutEmail(lead.jobTitle), limits.jobTitle) || undefined,
    countryCode: readCountryCode(lead.countryCode),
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
export type ChosenDetails = Omit<PlainDetails, 'googleEmail'>;
export type ChooseDetails = (plain: PlainDetails) => ChosenDetails;

export function readPlainTexts(lead: Omit<LeadDetails, 'phone'>): Omit<PlainDetails, 'phone'> {
  const email = normalizeEmail(lead.email);
  return { email, googleEmail: readGoogleEmail(email), nameAndCompany: readNameAndCompany(lead) };
}

function readPlainDetails({ phone, ...lead }: LeadDetails): PlainDetails {
  return { ...readPlainTexts(lead), phone: normalizePhone(phone, lead.countryCode) };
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

function hashIfPresent(value: string | undefined, hashText: (value: string) => string) {
  return value === undefined ? undefined : hashText(value);
}

export function rememberHashes() {
  const known = new Map<string, string>();
  return (value: string) => {
    const hashed = known.get(value) ?? hashDetail(value);
    known.set(value, hashed);
    return hashed;
  };
}

export function hashDetails(
  { email, phone, nameAndCompany }: ChosenDetails,
  memberId: string,
  hashText: (value: string) => string = hashDetail,
): MatchDetails | undefined {
  if (email === undefined && phone === undefined && nameAndCompany === undefined) {
    return undefined;
  }
  return {
    memberId,
    emailHash: hashIfPresent(email, hashText),
    phoneHash: hashIfPresent(phone, hashText),
    ...(nameAndCompany ?? noNameAndCompany),
  };
}

function createHashedDetails(choose: ChooseDetails) {
  return ({ lead, memberId }: { lead: LeadDetails; memberId: string }) =>
    hashDetails(choose(readPlainDetails(lead)), memberId);
}

export const toLinkedinDetails = createHashedDetails(chooseForLinkedin);
export const toMetaDetails = createHashedDetails(chooseForMeta);
export const toGoogleDetails = createHashedDetails(chooseForGoogle);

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
