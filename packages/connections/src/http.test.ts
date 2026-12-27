import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createSend, readHttpProblem, readRetryAfterMs } from './http.ts';
import { PlatformError } from './platform-error.ts';
import { startFakePlatforms } from './testing/fake-platforms.ts';
import type { FakePlatforms } from './testing/fake-platforms.ts';

const now = new Date('2026-12-27T09:00:00Z');
let fake: FakePlatforms;

beforeAll(async () => {
  fake = await startFakePlatforms();
});

afterAll(async () => {
  await fake.stop();
});

function createTestSend(fetch: typeof globalThis.fetch = globalThis.fetch) {
  return createSend({
    platform: 'slack',
    dependencies: { fetch, now: () => now },
    readProblem: (input) => readHttpProblem(input.answer, input.now),
  });
}

test('gives up on a platform that takes too long', async () => {
  fake.interrupt({ platform: 'slack', path: /auth\.test/, delayMs: 2000 });
  const send = createTestSend();
  await expect(
    send({
      operation: 'readPerson',
      url: new URL(`${fake.environment.SLACK_URL}/api/auth.test`),
      timeoutMs: 50,
      schema: z.unknown(),
    }),
  ).rejects.toMatchObject({ kind: 'temporary', platformCode: 'timeout' });
});

test('never follows a redirect, so a token stays with its platform', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(new Response(null, { status: 302, headers: { location: 'https://evil' } })),
  );
  const send = createTestSend(fetch);
  const url = new URL('https://slack.com/api/auth.test');
  await expect(
    send({ operation: 'readPerson', url, accessToken: 'secret', schema: z.unknown() }),
  ).rejects.toMatchObject({ kind: 'temporary', httpStatus: 302 });
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({ redirect: 'manual' });
});

test.each([
  ['17', 17_000],
  ['Sun, 27 Dec 2026 09:01:00 GMT', 60_000],
  ['Sun, 27 Dec 2026 08:00:00 GMT', 0],
  ['soon', undefined],
  ['', undefined],
])('reads the wait %j', (value, expected) => {
  expect(readRetryAfterMs(new Headers({ 'retry-after': value }), now)).toBe(expected);
});

test('keeps a code out of an error when it could hold a value', () => {
  const details = { kind: 'refused', platform: 'hubspot', operation: 'upsertContacts' } as const;
  const safe = new PlatformError({ ...details, httpStatus: 400, platformCode: 'INVALID_EMAIL' });
  expect(safe.message).toBe('hubspot upsertContacts: refused (400, INVALID_EMAIL)');
  const unsafe = new PlatformError({ ...details, platformCode: 'ada@example.com is not valid' });
  expect(unsafe.message).toBe('hubspot upsertContacts: refused');
  expect(unsafe.platformCode).toBeUndefined();
});
