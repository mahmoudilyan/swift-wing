import { expect, test } from 'vitest';
import { cleanPagePath, isPageBelow, isPrivatePage, readPageKey } from './page-path.ts';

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
