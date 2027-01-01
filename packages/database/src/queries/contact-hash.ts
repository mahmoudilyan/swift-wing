import { createHash } from 'node:crypto';
import { isBlank, toGoogleEmail } from '@swift-wing/shared';
import type { foundContactKind } from '../schema/index.ts';
import { readInternationalPhone } from './international-phone.ts';

export type FoundContactKind = (typeof foundContactKind.enumValues)[number];
export type Contact = { kind: FoundContactKind; value: string; country?: string | null };

const contactReaders: Record<FoundContactKind, (text: string) => string> = {
  email: (text) => toGoogleEmail(text) ?? text,
  phone: (text) => text.replaceAll(/\D/g, '').replace(/^00/, ''),
  name: (text) => text,
};

function foldContact(kind: FoundContactKind, value: string) {
  const text = value
    .normalize('NFC')
    .replaceAll(/[\s\u0085]+/g, '')
    .toLowerCase();
  return contactReaders[kind](text);
}

export function hashContact(workspaceId: string, kind: FoundContactKind, value: string) {
  return createHash('sha256')
    .update(`${workspaceId} ${kind} ${foldContact(kind, value)}`, 'utf8')
    .digest('hex');
}

function listSpellings({ kind, value, country }: Contact) {
  const phone = kind === 'phone' ? readInternationalPhone(value, country) : null;
  return phone === null ? [value] : [phone, value];
}

export function hashSpellings(workspaceId: string, contact: Contact): string[] {
  const { kind, value } = contact;
  return isBlank(value) || foldContact(kind, value) === ''
    ? []
    : listSpellings(contact).map((spelling) => hashContact(workspaceId, kind, spelling));
}

export function isSameContact(left: Contact, right: Contact) {
  const known = hashSpellings('', left);
  return hashSpellings('', right).some((hash) => known.includes(hash));
}
