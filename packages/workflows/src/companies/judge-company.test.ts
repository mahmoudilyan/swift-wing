import type { SourceCompany } from '@swift-wing/enrichment';
import type { CompanyQuery, SiteCheck } from '@swift-wing/shared';
import { expect, test, vi } from 'vitest';
import { checkCompanies } from './check-companies.ts';
import { judgeCompany } from './judge-company.ts';

const checkedAt = new Date('2026-12-15T12:00:00Z');

function describeSource(change: Partial<SourceCompany> = {}): SourceCompany {
  return {
    domain: 'rose.example',
    title: 'متجر الورد | توصيل سريع',
    country: null,
    emails: [],
    phones: [],
    links: [],
    ...change,
  };
}

function describeCheck(change: Partial<SiteCheck> = {}): SiteCheck {
  return {
    state: 'live',
    technologies: ['salla'],
    missingTechnologies: [],
    countryHint: null,
    emails: [],
    phones: [],
    whatsapp: null,
    instagram: null,
    checkedAt,
    ...change,
  };
}

const stores: CompanyQuery = {
  technologies: ['salla', 'zid'],
  without: [],
  match: 'any',
  countries: ['SA', 'AE'],
  includeUnknownCountry: true,
  seenWithinDays: 180,
  contact: 'any',
};

type Example = {
  source?: Partial<SourceCompany>;
  check?: Partial<SiteCheck>;
  query?: Partial<CompanyQuery>;
};

function judge({ source, check, query }: Example) {
  return judgeCompany(describeSource(source), describeCheck(check), {
    query: { ...stores, ...query },
    searched: ['salla'],
  });
}

function readUsable(example: Example) {
  const verdict = judge(example);
  if (verdict.kind !== 'usable') {
    throw new Error(verdict.kind);
  }
  return verdict.company;
}

test('describes a store the way it is saved', () => {
  expect(
    readUsable({
      source: { country: 'SA', emails: ['support@salla.sa', 'hello@rose.example'] },
      check: {
        technologies: ['salla', 'tabby'],
        phones: ['+966500000101'],
        whatsapp: '+966500000102',
        instagram: 'https://www.instagram.com/rose.example',
      },
    }),
  ).toEqual({
    domain: 'rose.example',
    name: 'متجر الورد',
    countryCode: 'SA',
    email: 'hello@rose.example',
    phone: '+966500000101',
    technologies: ['Salla', 'Tabby'],
    checkedOn: '2026-12-15',
    whatsapp: '+966500000102',
    instagram: 'https://www.instagram.com/rose.example',
  });
});

test.each<[string, Example, string | null]>([
  ['the source', { source: { country: 'AE', phones: ['+966500000101'] } }, 'AE'],
  ['a listed phone number', { source: { phones: ['966123456789', '00966500000101'] } }, 'SA'],
  ['the ending of the domain', { source: { domain: 'rose.com.sa' } }, 'SA'],
  ['a phone number on the page', { check: { phones: ['+971500000101'] } }, 'AE'],
  ['the WhatsApp number', { check: { whatsapp: '+971500000101' } }, 'AE'],
  ['a hint on the page', { check: { countryHint: 'SA' } }, 'SA'],
  ['nothing', {}, null],
])('takes the country from %s', (_place, example, country) => {
  expect(readUsable(example).countryCode).toBe(country);
});

test.each<[string, Example, string]>([
  ['whose website is gone', { check: { state: 'gone' } }, 'gone'],
  ['that left the platform', { check: { technologies: ['shopify'] } }, 'gone'],
  [
    'that has only one of two tools',
    { query: { technologies: ['salla', 'tabby'], match: 'all' } },
    'gone',
  ],
  ['in another country', { check: { phones: ['+201001000101'] } }, 'outside'],
  ['with a tool that is not wanted', { query: { without: ['zid'] } }, 'unfit'],
  [
    'whose page could not be read for the tool that is not wanted',
    { query: { without: ['zid'] }, check: { state: 'blocked', technologies: [] } },
    'unfit',
  ],
  ['without an email address', { query: { contact: 'email' } }, 'unfit'],
  ['without a phone number', { query: { contact: 'phone' } }, 'unfit'],
  ['without any contact', { query: { contact: 'email_or_phone' } }, 'unfit'],
])('leaves out a store %s', (_case, example, kind) => {
  expect(judge(example)).toEqual({ kind });
});

test('keeps a store without the tool that is not wanted', () => {
  const company = readUsable({
    query: { without: ['zid'], contact: 'email_or_phone' },
    check: { missingTechnologies: ['zid'], whatsapp: '+966500000102' },
  });
  expect(company.phone).toBe('+966500000102');
});

test('says that a store could not be confirmed when its page may not be read', () => {
  const company = readUsable({ check: { state: 'blocked', technologies: [] } });
  expect(company).toMatchObject({ technologies: ['Salla'], checkedOn: null });
});

test('checks twenty websites at a time and stops when enough were found', async () => {
  let open = 0;
  let most = 0;
  const checkSite = vi.fn(async () => {
    open += 1;
    most = Math.max(most, open);
    await Promise.resolve();
    open -= 1;
    return describeCheck();
  });
  const onProgress = vi.fn();
  const sources = Array.from({ length: 100 }, (_, index) =>
    describeSource({ domain: `shop-${String(index)}.example` }),
  );

  const { companies, counts } = await checkCompanies(
    { checkSite, now: () => checkedAt, onProgress },
    sources,
    { query: stores, searched: ['salla'], wantedCount: 25 },
  );

  expect(most).toBe(20);
  expect(checkSite).toHaveBeenCalledTimes(40);
  expect(onProgress).toHaveBeenCalledTimes(40);
  expect(companies).toHaveLength(40);
  expect(counts).toEqual({ checked: 40, gone: 0, outside: 0, unfit: 0 });
});

test('reads no website of the platform itself or of another country', async () => {
  const checkSite = vi.fn(() => Promise.reject(new Error('The website check broke')));

  const { companies, counts } = await checkCompanies(
    { checkSite, now: () => checkedAt, onProgress: () => undefined },
    [
      describeSource({ domain: 'salla.sa' }),
      describeSource({ domain: 'rose.eg' }),
      describeSource({ domain: 'oud.sa' }),
    ],
    { query: stores, searched: ['salla'], wantedCount: 10 },
  );

  expect(checkSite.mock.calls).toEqual([['oud.sa']]);
  expect(companies).toMatchObject([{ domain: 'oud.sa', checkedOn: null }]);
  expect(counts).toEqual({ checked: 1, gone: 0, outside: 1, unfit: 0 });
});
