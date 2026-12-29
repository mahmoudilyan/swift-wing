import { expect, test } from 'vitest';
import {
  cleanPagePath,
  hidePersonalParts,
  isPageBelow,
  isPrivatePage,
  readPageKey,
} from './page-path.ts';

test('keeps only the campaign of an address', () => {
  expect(cleanPagePath('/pricing?email=a%40b.example&utm_source=mail&token=1#top')).toBe(
    '/pricing?utm_source=mail',
  );
  expect(cleanPagePath('/pricing?utm_term=ada%40acme.example')).toBe('/pricing');
  expect(cleanPagePath('/%D8%A3%D8%B3%D8%B9%D8%A7%D8%B1')).toBe('/أسعار');
  expect(cleanPagePath('/a%00b\u0007')).toBe('/ab');
  expect(cleanPagePath('/broken%')).toBe('/broken%');
});

test.each([
  ['/Pricing/', '/pricing'],
  ['/en/pricing', '/pricing'],
  ['/ar-SA/pricing?utm_source=x', '/pricing'],
  ['/ar', '/'],
  ['/', '/'],
  ['//pricing//plans', '/pricing/plans'],
  ['/arabic/pricing', '/arabic/pricing'],
  ['/%D8%A3%D8%B3%D8%B9%D8%A7%D8%B1/', '/أسعار'],
])('compares %s as %s', (path, key) => {
  expect(readPageKey(path)).toBe(key);
});

test.each([
  '/checkout',
  '/checkouts/cn/abc',
  '/ar/cart',
  '/cart.php',
  '/my-account/orders',
  '/myaccount',
  '/login',
  '/users/log-in',
  '/users/sign_in',
  '/signin',
  '/forgotPassword',
  '/wp-admin/post.php',
  '/%63heckout',
  '/payment/return',
])('leaves %s alone', (path) => {
  expect(isPrivatePage(path)).toBe(true);
});

test.each(['/pricing', '/blog-introduction', '/designing', '/accounting', '/cartoons', '/'])(
  'collects %s',
  (path) => {
    expect(isPrivatePage(path)).toBe(false);
  },
);

test('knows the pages below a page', () => {
  expect(isPageBelow('/en/Careers/engineer', '/careers')).toBe(true);
  expect(isPageBelow('/careers', '/careers')).toBe(true);
  expect(isPageBelow('/careers-old', '/careers')).toBe(false);
});

test.each([
  ['/unsubscribe/sara@acme.example', '/unsubscribe/…'],
  ['/unsubscribe/sara%40acme.example/now?utm_source=mail', '/unsubscribe/…/now?utm_source=mail'],
  ['/reset/9f86d081884c7d659a2feaa0c55ad015', '/reset/…'],
  ['/invite/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI3In0.c2ln', '/invite/…'],
  ['/order/0b7f3c2e-3f0d-4c1b-9d56-2f1f0f6f7a11', '/order/…'],
  ['/shop;jsessionid=1A530637289A03B07199A44E8D531427', '/…'],
])('hides what belongs to one person in %s', (path, shown) => {
  expect(hidePersonalParts(path)).toBe(shown);
});

test.each([
  '/pricing',
  '/@acme',
  '/iphone-15-pro-max-256gb-black-titanium',
  '/blog/2026/12/internationalization',
  '/p1234567890',
  '/%D8%A3%D8%B3%D8%B9%D8%A7%D8%B1',
])('shows %s as it is', (path) => {
  expect(hidePersonalParts(path)).toBe(path);
});
