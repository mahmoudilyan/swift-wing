import { expect, test } from 'vitest';
import {
  collectedEventSchema,
  collectedMessageSchema,
  createSiteSchema,
  longestPath,
} from './site-contract.ts';

const visitor = '0199c3b0-0000-7000-8000-000000000001';
const id = '0199c3b0-0000-7000-8000-000000000002';
const key = `sw_${'a1'.repeat(12)}`;
const page = {
  id,
  kind: 'page',
  path: '/pricing',
  title: 'Pricing',
  referrer: '',
  at: '2026-12-28T10:00:00.000Z',
};

test('reads the address of a site', () => {
  expect(createSiteSchema.parse({ domain: ' https://www.Acme.example/shop ' })).toEqual({
    domain: 'acme.example',
    consent: 'always',
  });
  expect(createSiteSchema.safeParse({ domain: 'localhost' }).success).toBe(false);
});

test('reads the three kinds of events', () => {
  const form = { id, kind: 'form', path: '/contact', email: ' Sara@Acme.example ' };
  const events = [page, form, { id, kind: 'identify', token: 'a'.repeat(32) }];
  const message = collectedMessageSchema.parse({ key, visitor, events });
  expect(message.events[1]).toEqual({ ...form, email: 'sara@acme.example' });
});

test.each([
  { ...page, path: 'pricing' },
  { ...page, path: `/${'a'.repeat(longestPath)}` },
  { ...page, title: 'a\0b' },
  { ...page, at: 'yesterday' },
  { ...page, password: 'secret' },
  { id, kind: 'form', path: '/', email: 'nobody' },
  { id, kind: 'identify' },
  { id, kind: 'identify', token: 'short' },
])('refuses the event %j', (event) => {
  expect(collectedEventSchema.safeParse(event).success).toBe(false);
});

test('refuses a message without events, with too many, or with a broken key', () => {
  const accepts = (message: object) =>
    collectedMessageSchema.safeParse({ key, visitor, events: [page], ...message }).success;
  expect(accepts({})).toBe(true);
  expect(accepts({ events: [] })).toBe(false);
  expect(accepts({ events: Array.from({ length: 21 }, () => page) })).toBe(false);
  expect(accepts({ key: 'sw_short' })).toBe(false);
  expect(accepts({ visitor: 'me' })).toBe(false);
});
