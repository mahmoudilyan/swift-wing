import type { PendingCompany } from '@swift-wing/database';
import type { SourceCompany } from '@swift-wing/enrichment';
import type {
  CheckedCompany,
  CompanyQuery,
  SiteCheck,
  SiteWait,
  TechnologySlug,
} from '@swift-wing/shared';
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
    tiktok: null,
    snapchat: null,
    commercialRegistration: null,
    productCount: null,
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
  needsProducts: false,
};

type Example = {
  source?: Partial<SourceCompany>;
  check?: Partial<SiteCheck>;
  query?: Partial<CompanyQuery>;
  searched?: TechnologySlug[];
};

function judge({ source, check, query, searched = ['salla'] }: Example) {
  return judgeCompany(describeSource(source), describeCheck(check), {
    query: { ...stores, ...query },
    searched,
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
    origins: { country: 'store_catalog', email: 'store_catalog', phone: 'store_website' },
  });
});

const email = 'hello@rose.example';
const phone = '+966500000101';
test.each<[string, Example, Partial<CheckedCompany['origins']>]>([
  ['no details', {}, { country: null, email: null, phone: null }],
  ['an email of the website', { check: { emails: [email] } }, { email: 'store_website' }],
  ['an email of the catalog', { source: { emails: [email] } }, { email: 'store_catalog' }],
  [
    'the email of its domain before another one of the website',
    { source: { emails: [email] }, check: { emails: ['rose@other.example'] } },
    { email: 'store_catalog' },
  ],
  [
    'the same email in both places',
    { source: { emails: [email] }, check: { emails: [email] } },
    { email: 'store_website' },
  ],
  [
    'a phone of the website',
    { check: { phones: [phone] } },
    { phone: 'store_website', country: 'store_website' },
  ],
  [
    'a phone of the catalog',
    { source: { phones: [phone] }, check: { whatsapp: '+966500000102' } },
    { phone: 'store_catalog', country: 'store_catalog' },
  ],
  ['only a WhatsApp number', { check: { whatsapp: phone } }, { phone: 'store_website' }],
  ['a country of the catalog', { source: { country: 'SA' } }, { country: 'store_catalog' }],
  ['a hint on the page', { check: { countryHint: 'SA' } }, { country: 'store_website' }],
])('says where a detail of a store is from: %s', (_place, example, origins) => {
  expect(readUsable(example).origins).toMatchObject(origins);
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
  [
    'that is blocked and now lives on another platform',
    {
      query: { technologies: ['zid'] },
      searched: ['zid'],
      check: { state: 'blocked', technologies: ['salla'] },
    },
    'changed',
  ],
  ['without an email address', { query: { contact: 'email' } }, 'unfit'],
  ['without a phone number', { query: { contact: 'phone' } }, 'unfit'],
  ['without any contact', { query: { contact: 'email_or_phone' } }, 'unfit'],
])('leaves out a store %s', (_case, example, kind) => {
  expect(judge(example)).toEqual({ kind });
});

const shops = { technologies: ['salla', 'woocommerce'], needsProducts: true } as const;

test.each<[string, Partial<SiteCheck>, TechnologySlug[], string]>([
  ['with 5 products', { productCount: 5 }, ['woocommerce'], 'usable'],
  ['with 4 products', { productCount: 4 }, ['woocommerce'], 'unfit'],
  ['that does not show its products', { productCount: null }, ['woocommerce'], 'unfit'],
  ['that could not be read', { state: 'blocked', technologies: [] }, ['woocommerce'], 'unfit'],
  ['that moved to Salla', { technologies: ['salla', 'woocommerce'] }, ['woocommerce'], 'usable'],
  ['on Salla', { technologies: ['salla'] }, ['salla'], 'usable'],
  ['on Salla that could not be read', { state: 'blocked', technologies: [] }, ['salla'], 'usable'],
])('asks a WooCommerce website alone for products: one %s', (_case, check, searched, kind) => {
  const example = { check: { technologies: ['woocommerce'] as const, ...check }, searched };
  expect(
    judge({ ...example, query: { ...shops, technologies: [...shops.technologies] } }).kind,
  ).toBe(kind);
});

test('keeps a WooCommerce website without products until somebody leaves it out', () => {
  const check = { technologies: ['woocommerce'] as const, productCount: 0 };
  expect(judge({ check, query: { technologies: ['woocommerce'] } }).kind).toBe('usable');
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

function waitFor(domain: string, change: Partial<PendingCompany> = {}): PendingCompany {
  return {
    ...{ company: describeSource({ domain }), searched: ['salla'] },
    ...{ network: null, refusals: 0 },
    ...change,
  };
}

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
    waitFor(`shop-${String(index)}.example`),
  );

  const { left, results, usableCount } = await checkCompanies(
    { checkSite, onProgress },
    { build: { addedCount: 75, requestedCount: 100, pending: sources }, query: stores },
  );

  expect(most).toBe(20);
  expect(checkSite.mock.calls.length).toBeGreaterThanOrEqual(25);
  expect(checkSite.mock.calls.length).toBeLessThan(50);
  expect(onProgress).toHaveBeenCalled();
  expect(results).toHaveLength(usableCount);
  expect(left).toHaveLength(100 - usableCount);
});

test('tries a store again that was refused, and gives up on it alone after three times', async () => {
  const refuse = (network: string, hasAnsweredOthers = false): SiteWait => ({
    ...{ state: 'waiting', network, waitMs: 60_000, isPaused: true },
    ...{ wasRefused: true, hasAnsweredOthers },
  });
  const pending = [
    waitFor('rose.example', { network: '192.0.2.1', refusals: 2 }),
    waitFor('oud.example', { network: 'salla', refusals: 2 }),
    waitFor('pearl.example', { network: 'zid', refusals: 2 }),
  ];
  const { left, results } = await checkCompanies(
    {
      checkSite: (domain) =>
        Promise.resolve(
          domain === 'rose.example'
            ? refuse('192.0.2.1')
            : refuse(domain === 'oud.example' ? 'salla' : 'zid', domain === 'pearl.example'),
        ),
      onProgress: () => undefined,
    },
    { build: { addedCount: 0, requestedCount: 100, pending }, query: stores },
  );

  expect(results.map(({ domain, kind }) => [domain, kind])).toEqual([
    ['rose.example', 'unchecked'],
    ['pearl.example', 'unchecked'],
  ]);
  expect(left).toMatchObject([{ company: { domain: 'oud.example' }, refusals: 2 }]);
});

test('says so when a website check breaks, instead of guessing', async () => {
  await expect(
    checkCompanies(
      {
        checkSite: () => Promise.reject(new Error('Postgres is away')),
        onProgress: () => undefined,
      },
      {
        build: { addedCount: 0, requestedCount: 1, pending: [waitFor('oud.sa')] },
        query: stores,
      },
    ),
  ).rejects.toThrow('Postgres is away');
});
