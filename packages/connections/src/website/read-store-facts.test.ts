import { expect, test } from 'vitest';
import { readStoreFacts } from './read-store-facts.ts';

const nothing = { tiktok: null, snapchat: null, commercialRegistration: null };

test('reads the TikTok and Snapchat profiles a store links to', () => {
  const page = `
    <a href="https://www.tiktok.com/@Golden.Oud.Shop?lang=ar">TikTok</a>
    <a href="https://www.snapchat.com/add/Golden-Coffee1">Snapchat</a>`;

  expect(readStoreFacts(page)).toEqual({
    ...nothing,
    tiktok: 'https://www.tiktok.com/@golden.oud.shop',
    snapchat: 'https://www.snapchat.com/add/golden-coffee1',
  });
});

test('reads addresses that are escaped in the data of the page', () => {
  const page = String.raw`{"tiktok":"https:\/\/tiktok.com\/%40quiet_rose","snap":"https:\/\/snapchat.com\/@quiet_rose"}`;

  expect(readStoreFacts(page)).toMatchObject({
    tiktok: 'https://www.tiktok.com/@quiet_rose',
    snapchat: 'https://www.snapchat.com/add/quiet_rose',
  });
});

test.each([
  'https://www.tiktok.com/embed.js',
  'https://www.tiktok.com/ZSe3w5LN7/',
  'https://www.snapchat.com/share?link=shop.example',
  'https://tr.snapchat.com/p',
  'https://nottiktok.com/@somebody',
  'https://www.tiktok.com/@salla',
  'https://www.tiktok.com/@zid_sa',
  'https://www.tiktok.com/@storeepcom',
  'https://www.snapchat.com/add/zid.sa',
])('leaves out %s, which is not a profile of the store', (address) => {
  expect(readStoreFacts(`<a href="${address}">Follow</a>`)).toEqual(nothing);
});

test('takes the profile of the store when the platform is linked first', () => {
  const page = `
    <a href="https://www.tiktok.com/@salla">Made with Salla</a>
    <a href="https://www.tiktok.com/@noor.shop">TikTok</a>`;

  expect(readStoreFacts(page).tiktok).toBe('https://www.tiktok.com/@noor.shop');
});

test.each([
  ['the data of a Zid store', '<script>{"commercial_registration_number":"1010123456"}</script>'],
  [
    'escaped data',
    String.raw`<script>"{\"commercial_registration_number\":\"1010123456\"}"</script>`,
  ],
  ['a label in its own tag', '<p><span>رقم السجل التجاري:</span></p><p>1010123456</p>'],
  ['a short label', '<p>سجل تجاري 1010123456 الرقم الضريبي 300000000000003</p>'],
  ['Arabic digits', '<p>السجل التجاري: ١٠١٠١٢٣٤٥٦</p>'],
  ['English words', '<p>Commercial Registration No. 1010123456</p>'],
  ['a short English label', '<p>C.R. 1010123456</p>'],
])('reads the commercial registration from %s', (_, page) => {
  expect(readStoreFacts(page).commercialRegistration).toBe('1010123456');
});

test.each([
  ['an empty value', '<script>{"commercial_registration_number":""}</script>'],
  ['a tax number', '<p>الرقم الضريبي 300000000000003</p>'],
  ['a longer number behind the label', '<p>السجل التجاري 300000000000003</p>'],
  ['a phone behind the label', '<p>السجل التجاري. اتصل بنا 0551234567</p>'],
  ['a number far away', `<p>السجل التجاري ${'كلمة '.repeat(20)} 1010123456</p>`],
  ['words of the platform', '<script>{crn:"السجل التجاري",phone:"1010123456"}</script>'],
])('finds no commercial registration in %s', (_, page) => {
  expect(readStoreFacts(page).commercialRegistration).toBeNull();
});
