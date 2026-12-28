import { createServer } from 'node:http';
import { afterAll, expect, test } from 'vitest';
import type { FindAddresses } from '../safe-address.ts';
import { createSiteCheck } from './create-site-check.ts';
import { detectTechnologies } from './detect-technologies.ts';
import { findCountryHint } from './find-country-hint.ts';
import {
  isPlatformDomain,
  readCompanyEmail,
  readContacts,
  readInstagramAddress,
} from './read-contacts.ts';
import { readDomainCountry } from './read-domain-country.ts';
import { readPhoneNumber } from './read-phone-number.ts';
import { allowsHome } from './read-robots.ts';
import { readVisibleText } from './read-visible-text.ts';

type Shop = {
  status?: number;
  headers?: Record<string, string>;
  page?: string;
  robots?: string;
  robotsStatus?: number;
};

const checkedAt = new Date('2026-12-28T10:00:00Z');
const shops = new Map<string, Shop>();
const asked: string[] = [];
const server = createServer(({ headers, url = '' }, response) => {
  const [host = ''] = (headers.host ?? '').split(':');
  asked.push(`${host}${url}`);
  const shop = shops.get(host) ?? {};
  if (url === '/robots.txt') {
    response.writeHead(shop.robotsStatus ?? (shop.robots === undefined ? 404 : 200));
    response.end(shop.robots);
    return;
  }
  response.writeHead(shop.status ?? 200, shop.headers ?? {}).end(shop.page);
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
<p>التوصيل داخل المملكة العربية السعودية</p>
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
    checkedAt,
  });
  expect(asked).toEqual(['shop.example/robots.txt', 'shop.example/']);
});

test('knows Salla and Zid by their security policy, and never by their names alone', () => {
  const detect = (text: string, policy = '') =>
    detectTechnologies({ text, headers: { 'content-security-policy': policy } }).technologies;

  expect(detect('', "default-src 'self' s.salla.sa")).toEqual(['salla']);
  expect(detect('', 'connect-src https://api.zid.sa')).toEqual(['zid']);
  expect(detect('<img src="https://media.zid.store/a.png">')).toEqual(['zid']);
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
  expect(allowsHome({ status: 200, text })).toBe(isAllowed);
});

test.each([
  ['+966 50 000 0101', '+966500000101', 'SA'],
  ['00966500000101', '+966500000101', 'SA'],
  ['966500000101', '+966500000101', 'SA'],
  ['+٩٦٦', undefined, undefined],
  ['966123456789', undefined, undefined],
  ['+966500000000', undefined, undefined],
  ['0500000101', undefined, undefined],
])('reads the phone number %s', (value, text, country) => {
  expect(readPhoneNumber(value)).toEqual(text === undefined ? undefined : { text, country });
});

test('reads a local number with the country of the store', () => {
  expect(readPhoneNumber('0500000101', 'SA')?.text).toBe('+966500000101');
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
