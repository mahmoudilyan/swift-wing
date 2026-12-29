import { expect, test } from 'vitest';
import { allowsScript, allowsSending, readPolicies } from './read-security-policy.ts';

const address = new URL('https://app.example/signals.js?site=sw_a');
const wanted = { address, pageOrigin: 'https://shop.example', nonce: undefined };
const script = (policy: string, nonce?: string) =>
  allowsScript(readPolicies([policy]), { ...wanted, nonce });
const sending = (policy: string) =>
  allowsSending(readPolicies([policy]), {
    ...wanted,
    address: new URL('https://app.example/collect'),
  });

test.each([
  '',
  "frame-ancestors 'none'",
  'script-src https://app.example',
  'script-src app.example/signals.js',
  'script-src http://app.example',
  'script-src *.example',
  'script-src https:',
  'script-src *',
  'script-src app.example:*',
  "default-src 'none'; script-src-elem app.example",
])('a page with the policy "%s" may load the script', (policy) => {
  expect(script(policy)).toBe(true);
});

test.each([
  "script-src 'self'",
  "default-src 'self'",
  'script-src https://app.example/other.js',
  'script-src https://app.example:8443',
  'script-src *.app.example',
  "script-src app.example 'strict-dynamic' 'nonce-a'",
  "script-src app.example, script-src 'self'",
])('a page with the policy "%s" may not', (policy) => {
  expect(script(policy)).toBe(false);
});

test('a nonce on the tag opens a strict policy', () => {
  expect(script("script-src 'strict-dynamic' 'nonce-a'", 'a')).toBe(true);
  expect(script("script-src 'strict-dynamic' 'nonce-a'", 'b')).toBe(false);
});

test('the script on the same site needs only self', () => {
  const policies = readPolicies(["script-src 'self'"]);
  expect(allowsScript(policies, { ...wanted, pageOrigin: 'https://app.example' })).toBe(true);
});

test('visits need their own permission', () => {
  expect(sending('script-src app.example')).toBe(true);
  expect(sending("default-src 'self'; script-src app.example")).toBe(false);
  expect(sending("connect-src 'self' https://app.example")).toBe(true);
});
