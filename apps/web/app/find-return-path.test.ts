import { expect, test } from 'vitest';
import { findReturnPath } from './find-return-path.ts';

const address = 'https://example.com/lists/new?step=preview';

test('returns to the page that was asked for', () => {
  expect(findReturnPath(new Request(address), new URL(address))).toBe('/lists/new?step=preview');
});

test('returns to the page a form was sent from', () => {
  const headers = { referer: 'https://example.com/lists/new?into=1' };

  expect(findReturnPath(new Request(address, { method: 'POST', headers }), new URL(address))).toBe(
    '/lists/new?into=1',
  );
});

test.each([undefined, 'nowhere'])('returns to the lists when the page is %s', (referer) => {
  const headers = referer === undefined ? {} : { referer };

  expect(findReturnPath(new Request(address, { method: 'POST', headers }), new URL(address))).toBe(
    '/lists',
  );
});

test.each([
  ['https://other.example/lists/new', '/lists'],
  ['https://example.com//other.example/lists', '/other.example/lists'],
])('never leads to another website after a form from %s', (referer, path) => {
  const request = new Request(address, { method: 'POST', headers: { referer } });

  expect(findReturnPath(request, new URL(address))).toBe(path);
});
