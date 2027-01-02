import { createServer } from 'node:http';
import { afterAll, expect, test } from 'vitest';
import type { PaceTurn, SitePace } from '@swift-wing/shared';
import type { FindAddresses } from '../safe-address.ts';
import { createSiteCheck } from './create-site-check.ts';
import { detectTechnologies } from './detect-technologies.ts';
import { findCountryHint } from './find-country-hint.ts';
import { findNetwork } from './find-network.ts';
import {
  isPlatformDomain,
  readCompanyEmail,
  readContacts,
  readInstagramAddress,
} from './read-contacts.ts';
import { readDomainCountry } from './read-domain-country.ts';
import { readPhoneNumber } from './read-phone-number.ts';
import { allowsPath } from './read-robots.ts';
import { readVisibleText } from './read-visible-text.ts';

type Shop = {
  status?: number;
  headers?: Record<string, string>;
  page?: string;
  robots?: string;
  robotsStatus?: number;
  robotsHeaders?: Record<string, string>;
  products?: { status?: number; headers?: Record<string, string> };
};

const checkedAt = new Date('2026-12-28T10:00:00Z');
const shops = new Map<string, Shop>();
const asked: string[] = [];

function describeRobots({ robots, robotsHeaders = {}, robotsStatus }: Shop) {
  const status = robotsStatus ?? (robots === undefined ? 404 : 200);
  return { status, headers: robotsHeaders, body: robots };
}

function findPart(shop: Shop, url: string) {
  if (url === '/robots.txt') {
    return describeRobots(shop);
  }
  if (url.startsWith('/wp-json/')) {
    const { headers = {}, status = 200 } = shop.products ?? { status: 404 };
    return { status, headers, body: '[]' };
  }
  const { headers = {}, page, status = 200 } = shop;
  return { status, headers, body: page };
}

const server = createServer(({ headers: { host }, url = '' }, response) => {
  const [name = ''] = String(host).split(':');
  asked.push(`${name}${url}`);
  const { body, headers, status } = findPart(shops.get(name) ?? {}, url);
  response.writeHead(status, headers).end(body);
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
const port = typeof address === 'object' ? (address?.port ?? 0) : 0;

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const findAddresses: FindAddresses = (host) =>
  shops.has(host)
    ? Promise.resolve([{ address: '127.0.0.1', family: 4 }])
    : Promise.reject(Object.assign(new Error('missing'), { code: 'ENOTFOUND' }));

const checkSite = createSiteCheck({
  userAgent: 'SwiftwingBot/1.0',
  now: () => checkedAt,
  allowsPrivate: true,
  findAddresses,
  timeoutMs: 3000,
});

async function check(shop: Shop, host = 'shop.example') {
  shops.clear();
  asked.length = 0;
  shops.set(host, shop);
  return checkSite(`${host}:${String(port)}`);
}

const sallaPage = `<html><head><title>متجر الورد</title>
<link href="https://cdn.salla.network/theme.css"></head><body>
<a href="mailto:sales@shop.example?subject=hi">x</a> <a href="mailto:help@salla.sa">y</a>
<a href="tel:0500000101">call</a><a href="https:\\/\\/wa.me\\/966500000102">chat</a>
<a href="https://www.instagram.com/p/abc">post</a><a href="https://instagram.com/Rose.Shop/">us</a>
<a href="https://www.tiktok.com/@Rose.Shop?lang=ar">us</a><a href="https://tiktok.com/@salla">y</a>
<p>التوصيل داخل المملكة العربية السعودية</p><p>السجل التجاري: 1010123456</p>
<script>salla.config = {&quot;payments&quot;:[&quot;mada&quot;,&quot;tabby_installment&quot;,&quot;cod&quot;]}</script>
<script>const words = { mispay_installment: 'Pay later' };</script></body></html>`;

test('reads what a store on Salla shows', async () => {
  expect(await check({ page: sallaPage })).toEqual({
    state: 'live',
    technologies: ['salla', 'tabby'],
    missingTechnologies: ['tamara', 'mispay'],
    countryHint: 'SA',
    emails: ['sales@shop.example'],
    phones: ['+966500000101'],
    whatsapp: '+966500000102',
    instagram: 'https://www.instagram.com/rose.shop',
    tiktok: 'https://www.tiktok.com/@rose.shop',
    snapchat: null,
    commercialRegistration: '1010123456',
    productCount: null,
    tools: [],
    checkedAt,
    network: '127.0.0.1',
  });
  expect(asked).toEqual(['shop.example/robots.txt', 'shop.example/']);
});

test('knows Salla and Zid by their security policy, and never by their names alone', () => {
  const detect = (text: string, policy = '') =>
    detectTechnologies({ text, headers: { 'content-security-policy': policy } }).technologies;

  expect(detect('', "default-src 'self' s.salla.sa")).toEqual(['salla']);
  expect(detect('', 'connect-src https://api.zid.sa')).toEqual(['zid']);
  expect(detect('<img src="https://media.zid.store/a.png">')).toEqual(['zid']);
  expect(detect('<link href="https://cdn.storeep.com/fonts/a.woff">')).toEqual(['storeep']);
  expect(detect('Moved from Storeep, see storeep.com')).toEqual([]);
  expect(detect('We build stores on salla and zid. tabby_widget_enabled: false')).toEqual([]);
  expect(detect('<link href="/wp-content\\/plugins\\/woocommerce\\/a.css">')).toEqual([
    'woocommerce',
  ]);
  expect(detect('<script src="https://CDN.moyasar.com/x.js"></script>')).toEqual(['moyasar']);
});

test('says that an installment service is missing only when Salla lists its payments', () => {
  const read = (text: string) => detectTechnologies({ text, headers: {} });

  expect(read('cdn.salla.network')).toEqual({ technologies: ['salla'], missingTechnologies: [] });
  expect(read('cdn.salla.network "payments":["mada"]').missingTechnologies).toEqual([
    'tabby',
    'tamara',
    'mispay',
  ]);
  expect(read('media.zid.store "payments":["mada"]').missingTechnologies).toEqual([]);
  expect(read('cdn.salla.network "payments":["mada"] checkout.tabby.ai')).toEqual({
    technologies: ['salla', 'tabby'],
    missingTechnologies: ['tamara', 'mispay'],
  });
});

test('leaves out the contacts of the platform a store runs on', () => {
  const page = `
    <a href="mailto:help@storeep.com">Help</a><a href="mailto:hi@noor.example">Write</a>
    <a href="https://www.instagram.com/storeepcom">Storeep</a>
    <a href="https://www.instagram.com/noor.shop">Noor</a>`;

  expect(readContacts(page, null)).toMatchObject({
    emails: ['hi@noor.example'],
    instagram: 'https://www.instagram.com/noor.shop',
  });
});

test('calls a store gone when its domain, its page or its owner is gone', async () => {
  shops.clear();
  expect(await checkSite('nobody.example')).toMatchObject({ state: 'gone', technologies: [] });
  expect(await check({ status: 404 })).toMatchObject({ state: 'gone' });
  expect(await check({ page: '<h1>This domain is for sale</h1>' })).toMatchObject({
    state: 'gone',
  });
  expect(await check({ page: '<h1>Agency</h1>' })).toMatchObject({
    state: 'live',
    technologies: [],
  });
  expect(await check({ page: 'cdn.salla.network, the domain is for sale' })).toMatchObject({
    state: 'live',
  });
});

test('says when a page broke off, for what it shows is not everything', async () => {
  const large = `<link href="https://cdn.salla.network/a.css">${'x'.repeat(2 * 1024 * 1024)}tabby_installment`;
  expect(await check({ page: large })).toMatchObject({
    ...{ state: 'live', technologies: ['salla'], isCut: true },
  });
});

const shopPage = `<link href="/wp-content/plugins/woocommerce/a.css">
<li class="product type-product post-11 status-publish product-type-simple">
<span class="woocommerce-Price-amount amount"><bdi><span>&#36;</span>10.00</bdi></span></li>
<li class="product type-product post-12 status-publish product-type-simple">
<span class="woocommerce-Price-amount amount"><bdi>٢٥ <span>ر.س</span></bdi></span></li>`;

test('asks a WooCommerce website how many products have a price', async () => {
  const products = { headers: { 'x-wp-total': '48' } };
  expect(await check({ page: shopPage, products })).toMatchObject({
    ...{ state: 'live', technologies: ['woocommerce'], productCount: 48 },
  });
  expect(asked).toEqual([
    'shop.example/robots.txt',
    'shop.example/',
    'shop.example/wp-json/wc/store/v1/products?per_page=1&min_price=1',
  ]);
  const empty = { page: shopPage, products: { headers: { 'x-wp-total': '0' } } };
  expect(await check(empty)).toMatchObject({ productCount: 0 });
});

test.each([
  ['refuses', { products: { status: 401 } }],
  ['breaks', { products: { status: 500 } }],
  ['asks to slow down', { products: { status: 429 } }],
  ['does not count', { products: {} }],
  ['is closed to robots', { robots: 'User-agent: *\nDisallow: /wp-json/' }],
])('counts the products of the first page when the product list %s', async (_case, shop) => {
  expect(await check({ page: shopPage, ...shop })).toMatchObject({
    ...{ state: 'live', technologies: ['woocommerce'], productCount: 2 },
  });
});

test('does not say that a website sells nothing when nobody knows', async () => {
  const page = '<link href="/wp-content/plugins/woocommerce/a.css">';
  expect(await check({ page })).toMatchObject({ state: 'live', productCount: null });
});

test('looks at the address with www when the short one does not exist', async () => {
  const hosts: string[] = [];
  const check = createSiteCheck({
    userAgent: 'test',
    now: () => checkedAt,
    findAddresses: (host) => {
      hosts.push(host);
      const code = host === 'shop.example' ? 'ENOTFOUND' : 'EAI_AGAIN';
      return Promise.reject(Object.assign(new Error('missing'), { code }));
    },
  });

  expect(await check('shop.example')).toMatchObject({ state: 'blocked' });
  expect(hosts).toEqual(['shop.example', 'www.shop.example']);
});

test.each([
  { status: 403 },
  { status: 429 },
  { status: 503 },
  { page: '<title>Just a moment...</title>' },
  { robots: 'User-agent: *\nDisallow: /', page: sallaPage },
  { robotsStatus: 503, page: sallaPage },
])('does not judge a store that lets nobody in: %j', async (shop) => {
  expect(await check(shop)).toMatchObject({ state: 'blocked', technologies: [] });
});

function openPace(turns: PaceTurn[] = [], isWholeNetwork = false) {
  const calls: string[] = [];
  const pace: SitePace = {
    claim: (network) => {
      calls.push(`claim ${network}`);
      return Promise.resolve(turns.shift() ?? { isMine: true });
    },
    noteAnswer: (network) => {
      calls.push(`good ${network}`);
      return Promise.resolve();
    },
    notePause: (network, retryAfterMs) => {
      calls.push(`pause ${network} ${String(retryAfterMs)}`);
      return Promise.resolve({ waitMs: 180_000, hasAnsweredOthers: true });
    },
    noteRefusal: (network) => {
      calls.push(`refused ${network}`);
      return Promise.resolve({ isWholeNetwork });
    },
  };
  const options = { userAgent: 'test', now: () => checkedAt, allowsPrivate: true, findAddresses };
  const check = createSiteCheck({ ...options, pace, timeoutMs: 3000 });
  return { calls, check: (host: string) => check(`${host}:${String(port)}`) };
}

function openShops(...entries: [string, Shop][]) {
  shops.clear();
  asked.length = 0;
  for (const [host, shop] of entries) {
    shops.set(host, shop);
  }
}

const challenge = { 'cf-mitigated': 'challenge' };

test.each<[Shop, number | null]>([
  [{ status: 429, headers: challenge }, null],
  [{ status: 429 }, null],
  [{ status: 403, headers: { ...challenge, 'retry-after': '90' } }, 90_000],
  [{ status: 503, headers: { 'retry-after': '120' } }, 120_000],
  [{ status: 503, headers: { 'retry-after': 'Mon, 28 Dec 2026 10:05:00 GMT' } }, 300_000],
  [{ robotsStatus: 429, robotsHeaders: { 'retry-after': '60' }, page: sallaPage }, 60_000],
])('waits when a store asks to slow down: %j', async (shop, retryAfterMs) => {
  openShops(['shop.example', shop]);
  const { calls, check } = openPace();

  expect(await check('shop.example')).toEqual({
    ...{ state: 'waiting', network: '127.0.0.1', waitMs: 180_000, isPaused: true },
    ...{ wasRefused: true, hasAnsweredOthers: true },
  });
  expect(calls).toEqual(['claim 127.0.0.1', `pause 127.0.0.1 ${String(retryAfterMs)}`]);
});

test.each([{ status: 403 }, { status: 503 }, { status: 500 }])(
  'takes a refusal that asks for no pause for an answer: %j',
  async (shop) => {
    openShops(['shop.example', shop]);
    const { calls, check } = openPace();

    expect(await check('shop.example')).toMatchObject({ state: 'blocked', network: '127.0.0.1' });
    expect(calls).toEqual(['claim 127.0.0.1', 'good 127.0.0.1']);
  },
);

test('takes a store that guards itself for blocked, without a pause for its neighbours', async () => {
  openShops(['shop.example', { status: 403, headers: challenge }]);
  const { calls, check } = openPace();

  expect(await check('shop.example')).toMatchObject({ state: 'blocked', network: '127.0.0.1' });
  expect(calls).toEqual(['claim 127.0.0.1', 'refused 127.0.0.1']);
});

test('waits when one store after the other guards itself', async () => {
  openShops(['shop.example', { status: 403, headers: challenge }]);
  const { calls, check } = openPace([], true);

  expect(await check('shop.example')).toMatchObject({ state: 'waiting', wasRefused: true });
  expect(calls).toEqual(['claim 127.0.0.1', 'refused 127.0.0.1', 'pause 127.0.0.1 null']);
});

test('asks a store nothing while it is not its turn', async () => {
  openShops(['shop.example', { page: sallaPage }]);
  const { check } = openPace([{ isMine: false, waitMs: 700, isPaused: false }]);

  expect(await check('shop.example')).toMatchObject({
    ...{ state: 'waiting', waitMs: 700, isPaused: false, wasRefused: false },
  });
  expect(asked).toEqual([]);
});

test('waits for the turn of the platform a store sends its visitors to', async () => {
  const target = `http://shop-a.zid.store:${String(port)}/`;
  openShops(
    ['old.example', { status: 301, headers: { location: target } }],
    ['shop-a.zid.store', { page: 'media.zid.store' }],
  );
  const { calls, check } = openPace([
    { isMine: true },
    { isMine: false, waitMs: 20, isPaused: false },
  ]);

  expect(await check('old.example')).toMatchObject({ technologies: ['zid'], network: 'zid' });
  expect(calls).toEqual(['claim 127.0.0.1', 'claim zid', 'claim zid', 'good zid']);
});

test('finds the platform of a store by its address', () => {
  expect(findNetwork('shop.example', ['172.66.3.23', '162.159.143.27'])).toBe('salla');
  expect(findNetwork('Shop-a.zid.store', ['192.0.2.1'])).toBe('zid');
  expect(findNetwork('notzid.store', ['192.0.2.9', '192.0.2.1'])).toBe('192.0.2.1');
});

test('never calls a store gone because the name server is away', async () => {
  const check = createSiteCheck({
    userAgent: 'test',
    now: () => checkedAt,
    findAddresses: () => Promise.reject(Object.assign(new Error('later'), { code: 'EAI_AGAIN' })),
  });
  expect(await check('shop.example')).toMatchObject({ state: 'blocked' });
});

test.each([
  ['', true],
  ['User-agent: *\nDisallow: /cart', true],
  ['User-agent: *\nDisallow:', true],
  ['User-agent: *\nDisallow: /', false],
  ['User-agent: *\nDisallow: /*', false],
  ['User-agent: *\nDisallow: /\nAllow: /$', true],
  ['User-agent: GPTBot\nDisallow: /', true],
  ['User-agent: GPTBot\nUser-agent: SwiftwingBot\nDisallow: / # no', false],
  ['User-agent: *\nDisallow: /\n\nUser-agent: swiftwingbot\nAllow: /', true],
])('follows the robots file %j', (text, isAllowed) => {
  expect(allowsPath({ status: 200, text }, '/')).toBe(isAllowed);
});

test.each([
  ['Disallow: /careers', '/careers/buyer', false],
  ['Disallow: /careers$', '/careers/buyer', true],
  ['Disallow: /careers$', '/careers', false],
  ['Disallow: /*/jobs', '/ar/jobs?page=2', false],
  ['Disallow: /*.php$', '/jobs/view.php?id=1', true],
  ['Disallow: /*.php$', '/jobs/view.php', false],
  ['Disallow: /*?', '/careers?team=sales', false],
  ['Disallow: /\nAllow: /careers', '/careers/buyer', true],
  ['Disallow: /blog', '/careers', true],
])('follows the rule %j for %s', (rules, path, isAllowed) => {
  const text = `User-agent: *\n${rules}`;
  expect(allowsPath({ status: 200, text }, path)).toBe(isAllowed);
});

test.each([
  ['+966 50 000 0101', '+966500000101', 'SA'],
  ['00966500000101', '+966500000101', 'SA'],
  ['966500000101', '+966500000101', 'SA'],
  ['+٩٦٦٥٠٠٠٠٠١٠١', '+966500000101', 'SA'],
  ['+٩٦٦', undefined, undefined],
  ['966123456789', undefined, undefined],
  ['+966500000000', undefined, undefined],
  ['0500000101', undefined, undefined],
])('reads the phone number %s', (value, text, country) => {
  expect(readPhoneNumber(value)).toEqual(text === undefined ? undefined : { text, country });
});

test('reads a local number with the country of the store', () => {
  expect(readPhoneNumber('0500000101', 'SA')?.text).toBe('+966500000101');
  expect(readPhoneNumber('11961230145', 'BR')?.text).toBe('+5511961230145');
  expect(readContacts('<a href="tel:0500000101">', null).phones).toEqual([]);
});

test('takes no address of a platform for an address of the store', () => {
  expect(readCompanyEmail('Info@Shop.example')).toBe('info@shop.example');
  expect(readCompanyEmail('support@mail.zid.sa')).toBeUndefined();
  expect(readCompanyEmail('you@example.com')).toBeUndefined();
  expect(readInstagramAddress('https://instagram.com/explore')).toBeNull();
});

test.each([
  ['{"addressCountry":"KW"} السعودية', 'KW'],
  ['{"addressCountry":{"@type":"Country","name":"Saudi Arabia"}}', 'SA'],
  ['<a href="https://eauthenticate.saudibusiness.gov.sa/certificate-details/1">', 'SA'],
  ['<p>شحن سريع بالكويت</p>', 'KW'],
  ['<p>We ship to Kuwait and Qatar</p>', null],
  ['<p>A roman woman</p>', null],
  ['<script>const country = "Kuwait"</script><p>Shop</p>', null],
  ['', null],
])('finds the country in %s', (html, country) => {
  expect(findCountryHint(html)).toBe(country);
});

test.each([
  ['shop.com.sa', 'SA'],
  ['shop.ae', 'AE'],
  ['shop.co.uk', 'GB'],
  ['shop.xn--mgberp4a5d4ar', 'SA'],
  ['shop.xn--mgbayh7gpa', 'JO'],
  ['shop.xn--mgbc0a9azcg', 'MA'],
  ['shop.xn--mgbcpq6gpa1a', 'BH'],
  ['shop.xn--qxam', 'GR'],
  ['shop.xn--90ae', 'BG'],
  ['shop.xn--4gbrim', null],
  ['shop.com', null],
  ['shop.co', null],
  ['shop.me', null],
  ['shop.store', null],
])('reads the country of the domain %s', (domain, country) => {
  expect(readDomainCountry(domain)).toBe(country);
});

test('knows the websites of the platforms themselves', () => {
  expect(['www.Salla.sa', 'zid.sa', 'shop.zid.store'].map(isPlatformDomain)).toEqual([
    true,
    true,
    false,
  ]);
});

test('reads only what a visitor sees', () => {
  expect(readVisibleText('<p>One<br>two</p><style>p{}</style ><script>x</script>three')).toBe(
    'One two three',
  );
  expect(readVisibleText('one <script>never closed')).toBe('one');
});
