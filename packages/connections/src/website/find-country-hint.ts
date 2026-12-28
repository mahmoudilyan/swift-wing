import { countries, findCountryCode } from '@swift-wing/shared';
import { readVisibleText } from './read-visible-text.ts';

const saudiCertificate = 'eauthenticate.saudibusiness.gov.sa/certificate-details';
const writtenNames: Readonly<Record<string, readonly string[]>> = {
  AE: ['الإمارات', 'الامارات', 'united arab emirates', 'uae'],
  BH: ['البحرين', 'bahrain'],
  DZ: ['الجزائر', 'algeria'],
  EG: ['مصر', 'egypt'],
  IQ: ['العراق', 'iraq'],
  JO: ['الأردن', 'الاردن'],
  KW: ['الكويت', 'kuwait'],
  LB: ['لبنان', 'lebanon'],
  LY: ['ليبيا', 'libya'],
  MA: ['المغرب', 'morocco'],
  OM: ['سلطنة عمان', 'سلطنة عُمان', 'oman'],
  PS: ['فلسطين', 'palestine'],
  QA: ['دولة قطر', 'qatar'],
  SA: ['السعودية', 'saudi arabia', 'ksa'],
  SD: ['السودان', 'sudan'],
  SY: ['سوريا', 'syria'],
  TN: ['تونس', 'tunisia'],
  YE: ['اليمن', 'yemen'],
};
const patterns = Object.entries(writtenNames).map(([code, names]) => ({
  code,
  pattern: new RegExp(`(?<![\\p{L}\\p{M}])[وبلفك]?(?:${names.join('|')})(?![\\p{L}\\p{M}])`, 'u'),
}));
const codes = new Set(countries.map(({ code }) => code));

export function readCountryCode(value: string) {
  const code = value.trim().toUpperCase();
  return codes.has(code) ? code : findCountryCode(value);
}

function readStoreAddress(html: string) {
  const [, plain, named] =
    /"addresscountry" ?: ?(?:"([^"]{2,60})"|\{[^{}]{0,200}"name" ?: ?"([^"]{2,60})")/i.exec(html) ??
    [];
  return readCountryCode(plain ?? named ?? '');
}

export function findCountryHint(html: string) {
  if (html.includes(saudiCertificate)) {
    return 'SA';
  }
  const address = readStoreAddress(html);
  if (address !== undefined) {
    return address;
  }
  const text = readVisibleText(html).toLowerCase();
  const named = patterns.filter(({ pattern }) => pattern.test(text));
  return named.length === 1 ? (named[0]?.code ?? null) : null;
}
