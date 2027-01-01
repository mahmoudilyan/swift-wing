import { expect, test } from 'vitest';
import { countries } from './countries.ts';
import {
  findCountryCode,
  foldCompany,
  foldText,
  isBlank,
  readCompanySize,
  readCountry,
  readDomain,
  readEmail,
  readLinkedinSlug,
  splitName,
} from './lead-values.ts';

test.each(['', '  ', '-', 'N/A', 'na', ' None ', 'NULL'])('treats %j as blank', (value) => {
  expect(isBlank(value)).toBe(true);
});

test.each(['0', 'Nadia', 'n.a.', '--'])('does not treat %j as blank', (value) => {
  expect(isBlank(value)).toBe(false);
});

test.each([
  ['acme.com', 'acme.com'],
  [' https://WWW.Acme.com/about?x=1 ', 'acme.com'],
  ['http://shop.acme.co.uk.', 'shop.acme.co.uk'],
  ['acme.com:8080/path', 'acme.com'],
  ['münchen.de', 'xn--mnchen-3ya.de'],
  ['пример.рф', 'xn--e1afmkfd.xn--p1ai'],
])('reads the domain of %j', (value, domain) => {
  expect(readDomain(value)).toBe(domain);
});

test.each([
  '',
  'colmdevane',
  'localhost',
  '10.0.0.1',
  '3.14',
  'acme corp.com',
  'a_b.com',
  'acme.c',
])('finds no domain in %j', (value) => {
  expect(readDomain(value)).toBeUndefined();
});

test.each([
  ['https://www.linkedin.com/in/Ada-Lovelace/', 'ada-lovelace'],
  ['linkedin.com/in/ada', 'ada'],
  ['https://de.linkedin.com/in/j%C3%BCrgen?trk=x', 'jürgen'],
  ['https://linkedin.com/in/ada/details/experience', 'ada'],
])('reads the LinkedIn name of %j', (value, slug) => {
  expect(readLinkedinSlug(value)).toBe(slug);
});

test('reads both spellings of an accent as one LinkedIn name', () => {
  expect(readLinkedinSlug('linkedin.com/in/ju%CC%88rgen')).toBe(
    readLinkedinSlug('linkedin.com/in/j%C3%BCrgen'),
  );
});

test.each([
  '',
  'https://linkedin.com/company/acme',
  'https://linkedin.com/in/',
  'https://notlinkedin.com/in/ada',
  'https://linkedin.com.evil.com/in/ada',
  'https://linkedin.com/in/%E0%A4%A',
  'https://linkedin.com/in/ada%00',
  'javascript://linkedin.com/in/ada%0Aalert(1)',
])('finds no LinkedIn name in %j', (value) => {
  expect(readLinkedinSlug(value)).toBeUndefined();
});

test('reads an email without case or outer spaces', () => {
  expect(readEmail(' Ada@Example.COM ')).toBe('ada@example.com');
  expect(readEmail('ada@example')).toBeUndefined();
  expect(readEmail('ada')).toBeUndefined();
});

test('reads no email that is longer than an address can be', () => {
  const domain = `${'a'.repeat(60)}.${'b'.repeat(60)}.${'c'.repeat(60)}.com`;
  const nameLength = 254 - domain.length - 1;

  expect(readEmail(`${'x'.repeat(nameLength)}@${domain}`)).toHaveLength(254);
  expect(readEmail(`${'x'.repeat(nameLength + 1)}@${domain}`)).toBeUndefined();
});

test.each([
  ['201-500', 201],
  ['1,001-5,000 employees', 1001],
  ['10.001+', 10_001],
  ['12 500', 12_500],
  ['about 40', 40],
  ['1234,567', 1234],
  ['1,5', 1],
])('reads the company size %j', (value, size) => {
  expect(readCompanySize(value)).toBe(size);
});

test.each(['', 'many', '99999999999'])('finds no company size in %j', (value) => {
  expect(readCompanySize(value)).toBeUndefined();
});

test.each([
  ['de', 'Germany'],
  ['DEU', 'Germany'],
  [' germany ', 'Germany'],
  ['UK', 'United Kingdom'],
  ['U.S.A.', 'United States'],
  ['Cote d’Ivoire', "Côte d'Ivoire"],
  ['Türkiye', 'Turkey'],
  [' Narnia ', 'Narnia'],
])('reads the country %j', (value, country) => {
  expect(readCountry(value)).toBe(country);
});

test('finds the code of a country in any spelling', () => {
  expect(findCountryCode('Viet Nam')).toBe('VN');
  expect(findCountryCode('Narnia')).toBeUndefined();
});

test.each([
  ['SA', ['KSA', 'ksa', 'K.S.A.', 'Kingdom of Saudi Arabia', 'السعودية', 'السعوديه']],
  ['SA', ['المملكة العربية السعودية', 'المملكه العربيه السعوديه', 'Saudi']],
  ['SA', ['المملكة السعودية', 'المملكه السعوديه', 'العربية السعودية', 'العربيه السعوديه']],
  ['SA', ['Saudi Arabia (SA)', 'السعودية (SA)', 'السعوديه (SA)']],
  ['AE', ['الإمارات العربيه المتحده', 'United Arab Emirates (AE)']],
  ['EG', ['Egypt (EG)', 'جمهوريه مصر العربيه']],
  ['AE', ['UAE', 'U.A.E.', 'الإمارات', 'الامارات', 'الإمارات العربية المتحدة']],
  ['BH', ['البحرين']],
  ['DZ', ['الجزائر']],
  ['EG', ['مصر', 'جمهورية مصر العربية', 'Arab Republic of Egypt']],
  ['IQ', ['العراق']],
  ['JO', ['الأردن', 'الاردن']],
  ['KW', ['الكويت']],
  ['LB', ['لبنان']],
  ['LY', ['ليبيا']],
  ['MA', ['المغرب']],
  ['OM', ['سلطنة عمان', 'سلطنة عُمان', 'عُمان', 'عمان']],
  ['PS', ['فلسطين']],
  ['QA', ['قطر', 'دولة قطر']],
  ['SD', ['السودان']],
  ['SY', ['سوريا']],
  ['TN', ['تونس']],
  ['YE', ['اليمن']],
  ['US', ['United States (US)']],
  ['GB', ['United Kingdom (UK)']],
])('knows the country %s by its other names', (code, names) => {
  expect(names.map(findCountryCode)).toEqual(names.map(() => code));
});

test('reads each country with its code behind the name', () => {
  for (const { code, name } of countries) {
    expect(findCountryCode(`${name} (${code})`)).toBe(code);
  }
});

test.each([
  'Georgia (GA)',
  'Georgia (US)',
  'Saudi Arabia (US)',
  'United States (SA)',
  'Narnia (US)',
])('reads no country from %j, where name and code do not agree', (value) => {
  expect(findCountryCode(value)).toBeUndefined();
});

test.each(['America', 'Texas', 'US / Saudi Arabia', 'United States Minor'])(
  'does not take %j for the United States',
  (value) => {
    expect(findCountryCode(value)).toBeUndefined();
  },
);

test('lists every country once, and reads each spelling back', () => {
  expect(countries).toHaveLength(249);
  for (const { code, alpha3, name } of countries) {
    expect([code, alpha3, name].map(readCountry)).toEqual([name, name, name]);
  }
});

test('folds text to plain words', () => {
  expect(foldText('  Zoë  O’Brien-Smith, Jr. ')).toBe('zoe o brien smith jr');
  expect(foldText('ﬁrst_name')).toBe('first name');
});

test.each([
  ['Alder & Rowe GmbH & Co. KG', 'alder rowe'],
  ['Acme, Inc.', 'acme'],
  ['SE', 'se'],
  ['Limited Brands', 'limited brands'],
])('folds the company %j', (value, folded) => {
  expect(foldCompany(value)).toBe(folded);
});

test.each([
  ['Ada King Lovelace', { first: 'Ada King', last: 'Lovelace' }],
  [' Cher ', { first: '', last: 'Cher' }],
  ['', { first: '', last: '' }],
])('splits the name %j', (value, parts) => {
  expect(splitName(value)).toEqual(parts);
});
