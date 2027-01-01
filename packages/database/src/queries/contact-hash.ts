import { createHash } from 'node:crypto';
import { isBlank, toGoogleEmail } from '@swift-wing/shared';
import type { foundContactKind } from '../schema/index.ts';
import { readInternationalPhone } from './international-phone.ts';

export type FoundContactKind = (typeof foundContactKind.enumValues)[number];
export type Contact = { kind: FoundContactKind; value: string; country?: string | null };

const digitMask = 0xf;
const unseen = /[\s\u0085\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f]+/g;

function toPlainDigits(text: string) {
  return text.replaceAll(/[٠-٩۰-۹]/g, (digit) => String((digit.codePointAt(0) ?? 0) & digitMask));
}

const contactReaders: Record<FoundContactKind, (text: string) => string> = {
  email: (text) => toGoogleEmail(text) ?? text,
  phone: (text) => toPlainDigits(text).replaceAll(/\D/g, '').replace(/^00/, ''),
  name: (text) => text,
};

function foldContact(kind: FoundContactKind, value: string) {
  return contactReaders[kind](value.normalize('NFC').replaceAll(unseen, '').toLowerCase());
}

export function hashContact(
  workspaceId: string,
  kind: FoundContactKind,
  value: string,
): string | undefined {
  const text = foldContact(kind, value);
  return text === ''
    ? undefined
    : createHash('sha256').update(`${workspaceId} ${kind} ${text}`, 'utf8').digest('hex');
}

function listSpellings({ kind, value, country }: Contact) {
  const phone = kind === 'phone' ? readInternationalPhone(value, country) : null;
  return phone === null ? [value] : [phone, value];
}

export function hashSpellings(workspaceId: string, contact: Contact): string[] {
  const spellings = isBlank(contact.value) ? [] : listSpellings(contact);
  const hashes = spellings.flatMap(
    (spelling) => hashContact(workspaceId, contact.kind, spelling) ?? [],
  );
  return [...new Set(hashes)];
}

export function isSameContact(left: Contact, right: Contact) {
  const known = hashSpellings('', left);
  return hashSpellings('', right).some((hash) => known.includes(hash));
}
