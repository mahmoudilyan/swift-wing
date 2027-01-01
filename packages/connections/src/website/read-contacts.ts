import { readEmail } from '@swift-wing/shared';
import { platformProfiles } from './platform-profiles.ts';
import { readPhoneNumber } from './read-phone-number.ts';

const mostContacts = 5;
const instagramPages = new Set([
  'accounts',
  'about',
  'developer',
  'direct',
  'explore',
  'legal',
  'p',
  'reel',
  'reels',
  'share',
  'stories',
  'tv',
]);
const platformDomains: readonly string[] = [
  'domain.com',
  'example.com',
  'opencart.com',
  'salla.com',
  'salla.dev',
  'salla.sa',
  'sentry.io',
  'shopify.com',
  'storeep.com',
  'woocommerce.com',
  'wixpress.com',
  'wordpress.com',
  'youcan.shop',
  'youcan.store',
  'zid.sa',
  'zid.store',
];

function decode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function collect(source: string, pattern: RegExp) {
  return [...source.matchAll(pattern)].map(([, value = '']) => decode(value));
}

export function isPlatformDomain(domain: string) {
  return platformDomains.includes(domain.toLowerCase().replace(/^www\./, ''));
}

export function belongsToPlatform(domain: string) {
  return platformDomains.some((platform) => domain === platform || domain.endsWith(`.${platform}`));
}

export function readCompanyEmail(value: string) {
  const email = readEmail(value);
  return belongsToPlatform(email?.split('@').at(-1) ?? '') ? undefined : email;
}

function keepFirst(values: readonly (string | undefined)[]) {
  return [...new Set(values)].filter((value) => value !== undefined).slice(0, mostContacts);
}

function findWhatsapp(source: string) {
  const numbers = [
    ...collect(source, /wa\.me\/((?:%2b|\+)?\d{8,15})(?!\d)/gi),
    ...collect(source, /whatsapp[^"'<>\s]{0,40}[?&]phone=((?:%2b|\+)?\d{8,15})(?!\d)/gi),
  ];
  return numbers.map((number) => readPhoneNumber(number)).find((phone) => phone !== undefined);
}

function findInstagram(source: string) {
  const name = collect(source, /instagram\.com\/(?:#!\/)?([\w.]{1,30})/gi)
    .map((value) => value.toLowerCase().replace(/\.$/, ''))
    .find((value) => value !== '' && !instagramPages.has(value) && !platformProfiles.has(value));
  return name === undefined ? null : `https://www.instagram.com/${name}`;
}

export function readInstagramAddress(value: string) {
  return findInstagram(value);
}

export function readContacts(html: string, homeCountry: string | null) {
  const source = html.replaceAll('\\/', '/').replaceAll('&amp;', '&');
  const phones = [
    ...collect(source, /tel:([+\d ().%-]{6,30})/gi),
    ...collect(source, /"telephone" ?: ?"([^"]{6,30})"/gi),
  ];
  return {
    emails: keepFirst([
      ...collect(source, /mailto:([^"'?<>\s]{3,254})/gi).map(readCompanyEmail),
      ...collect(source, /"email" ?: ?"([^"]{3,254})"/gi).map(readCompanyEmail),
    ]),
    phones: keepFirst(phones.map((phone) => readPhoneNumber(phone, homeCountry)?.text)),
    whatsapp: findWhatsapp(source)?.text ?? null,
    instagram: findInstagram(source),
  };
}
