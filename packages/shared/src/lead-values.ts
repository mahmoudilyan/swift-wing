import { z } from 'zod';
import { countries, otherCountryNames } from './countries.ts';
import type { Country } from './countries.ts';
import { findTextParts } from './plain-letters.ts';

export const blankMarkers: readonly string[] = ['', '-', 'n/a', 'na', 'none', 'null'];
const companyForms = new Set(
  'gmbh ag kg se co inc llc ltd limited corp corporation plc sa sas sarl srl spa bv nv ab as oy'.split(
    ' ',
  ),
);
const gulfCompanyForms = new Set(
  'bsc bscc cjsc dmcc est fz fzc fzco fze fzllc jsc ksc kscc llp opc pjsc pllc psc pte pvt qpsc qsc sae sal sao saoc saog spc wll'.split(
    ' ',
  ),
);
const largestCompanySize = 2_147_483_647;
const longestEmail = 254;
const emailSchema = z.email().max(longestEmail);

export function isBlank(value: string) {
  return blankMarkers.includes(value.trim().toLowerCase());
}

export function foldText(value: string) {
  const text = value.normalize('NFKD');
  const { isUneven, marks, others } = findTextParts(text);
  const plain = text.replaceAll(marks, '').toLowerCase();
  return (isUneven.test(plain) ? plain.replaceAll(others, ' ') : plain).trim();
}

export function foldCompany(value: string) {
  const words = foldText(value).split(' ');
  while (words.length > 1 && companyForms.has(words.at(-1) ?? '')) {
    words.pop();
  }
  return words.join(' ');
}

function isCompanyForm(word: string) {
  const form = foldText(word).replaceAll(' ', '');
  return companyForms.has(form) || gulfCompanyForms.has(form);
}

export function withoutCompanyForm(value: string) {
  const words = value.trim().split(/\s+/);
  while (words.length > 1 && isCompanyForm(words.at(-1) ?? '')) {
    words.pop();
  }
  return words.join(' ');
}

function readUrl(value: string) {
  const trimmed = value.trim();
  const address = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return /^https?:/i.test(address) && URL.canParse(address) ? new URL(address) : undefined;
}

export function readDomain(value: string) {
  const domain = readUrl(value)
    ?.hostname.toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  const labels = domain?.split('.') ?? [];
  const isDomain =
    labels.length >= 2 &&
    labels.every((label) => /^[a-z\d-]{1,63}$/.test(label)) &&
    /[a-z].*[a-z]/.test(labels.at(-1) ?? '');
  return isDomain ? domain : undefined;
}

export const sharedStoreHosts: readonly string[] = ['salla.sa'];

export function readCompanyAddress(value: string) {
  const domain = readDomain(value);
  if (domain === undefined || !sharedStoreHosts.includes(domain)) {
    return domain;
  }
  const store = readUrl(value)?.pathname.split('/')[1]?.toLowerCase() ?? '';
  return store === '' ? domain : `${domain}/${store}`;
}

function decode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

export function readLinkedinSlug(value: string) {
  const url = readUrl(value);
  if (url === undefined || !/(^|\.)linkedin\.com\.?$/i.test(url.hostname)) {
    return undefined;
  }
  const slug = /^\/in\/([^/]+)/i.exec(url.pathname)?.[1];
  const text = slug === undefined ? undefined : decode(slug);
  return text === undefined || /\p{Cc}/u.test(text)
    ? undefined
    : text.normalize('NFC').toLowerCase();
}

export function readEmail(value: string) {
  return emailSchema.safeParse(value.trim().toLowerCase()).data;
}

export function readSpacedEmail(value: string) {
  return readEmail(value.replaceAll(/\s/g, ''));
}

export function readWholeNumber(value: string) {
  const digits = /\d{1,3}(?:[,.\s]\d{3})+(?!\d)|\d+/.exec(value)?.[0];
  return digits === undefined ? undefined : Number(digits.replaceAll(/\D/g, ''));
}

export function readCompanySize(value: string) {
  const size = readWholeNumber(value);
  return size === undefined || size > largestCompanySize ? undefined : size;
}

function foldCountry(value: string) {
  return foldText(value).replaceAll(/ه(?!\p{L})/gu, 'ة');
}

function listSpellings({ code, alpha3, name }: Country) {
  const names = [
    name,
    ...Object.entries(otherCountryNames).flatMap(([other, its]) => (its === code ? [other] : [])),
  ];
  return [code, alpha3, ...names, ...names.map((written) => `${written} (${code})`)];
}

const countriesByText = new Map(
  countries.flatMap((country) =>
    listSpellings(country).map((text) => [foldCountry(text), country] as const),
  ),
);

export function readCountry(value: string) {
  return countriesByText.get(foldCountry(value))?.name ?? value.trim();
}

export function findCountryCode(value: string) {
  return countriesByText.get(foldCountry(value))?.code;
}

export function splitName(value: string) {
  const words = value.trim().split(/\s+/);
  const last = words.pop() ?? '';
  return { first: words.join(' '), last };
}
