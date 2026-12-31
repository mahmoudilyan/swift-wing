import type { SiteCheck } from '@swift-wing/shared';
import { readVisibleText } from './read-visible-text.ts';

export type StoreFacts = Pick<SiteCheck, 'tiktok' | 'snapchat' | 'commercialRegistration'>;

const platformProfiles: ReadonlySet<string> = new Set([
  'salla',
  'salla.sa',
  'salla_sa',
  'sallaapp',
  'shopify',
  'woocommerce',
  'wordpress',
  'youcan.shop',
  'youcanshop',
  'zid',
  'zid.sa',
  'zid_sa',
  'zidsa',
]);
const firstArabicDigit = 0x06_60;

function findProfile(source: string, pattern: RegExp) {
  return [...source.matchAll(pattern)]
    .map(([, name = '']) => name.toLowerCase().replace(/\.$/, ''))
    .find((name) => name !== '' && !platformProfiles.has(name));
}

function readDigits(text: string) {
  return text.replaceAll(/[٠-٩]/g, (digit) =>
    String((digit.codePointAt(0) ?? firstArabicDigit) - firstArabicDigit),
  );
}

function findRegistration(source: string) {
  const inData = /"commercial_registration_number" ?: ?"([1-7]\d{9})"/.exec(
    source.replaceAll('\\"', '"'),
  );
  if (inData?.[1] !== undefined) {
    return inData[1];
  }
  const text = readDigits(readVisibleText(source));
  const labelled =
    /(?:سجل\s+(?:ال)?تجاري|commercial\s+registration|\bC\.?R\.?(?=[\s:]))\D{0,30}?(?<!\d)([1-7]\d{9})(?!\d)/i.exec(
      text.replaceAll('السجل', 'سجل'),
    );
  return labelled?.[1] ?? null;
}

export function readStoreFacts(html: string): StoreFacts {
  const source = html.replaceAll(/\\+\//g, '/');
  const tiktok = findProfile(source, /(?<![\w-])tiktok\.com\/(?:@|%40)([\w.]{2,24})/gi);
  const snapchat = findProfile(
    source,
    /(?<![\w-])(?:www\.)?snapchat\.com\/(?:add\/@?|@|%40)([\w.-]{3,15})(?![\w.-])/gi,
  );
  return {
    tiktok: tiktok === undefined ? null : `https://www.tiktok.com/@${tiktok}`,
    snapchat: snapchat === undefined ? null : `https://www.snapchat.com/add/${snapchat}`,
    commercialRegistration: findRegistration(source),
  };
}
