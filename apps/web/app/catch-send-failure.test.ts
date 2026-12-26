import { redirect } from 'react-router';
import { expect, test } from 'vitest';
import { catchSendFailure } from './catch-send-failure.ts';

test('passes on the answer', async () => {
  expect(await catchSendFailure('Offline', () => Promise.resolve({ value: 1 }))).toEqual({
    value: 1,
  });
});

test('explains a request that failed to send', async () => {
  const answer = await catchSendFailure('Offline', () =>
    Promise.reject(new TypeError('Failed to fetch')),
  );

  expect(answer).toMatchObject({ data: { error: 'Offline' }, init: { status: 503 } });
});

test('lets a redirect through', async () => {
  const redirectToSignIn = redirect('/sign-in');

  await expect(
    catchSendFailure('Offline', async () => {
      await Promise.resolve();
      throw redirectToSignIn;
    }),
  ).rejects.toBe(redirectToSignIn);
});
