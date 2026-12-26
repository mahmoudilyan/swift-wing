import { redirect } from 'react-router';
import { expect, test } from 'vitest';
import { catchSendFailure } from './catch-send-failure.ts';

test('passes on the answer', async () => {
  expect(await catchSendFailure(() => Promise.resolve({ value: 1 }))).toEqual({ value: 1 });
});

test('explains a request that failed to send', async () => {
  const answer = await catchSendFailure(() => Promise.reject(new TypeError('Failed to fetch')));

  expect(answer.data.error).toContain('We could not send this.');
  expect(answer.init).toEqual({ status: 503 });
});

test('lets a redirect through', async () => {
  const redirectToSignIn = redirect('/sign-in');

  await expect(
    catchSendFailure(async () => {
      await Promise.resolve();
      throw redirectToSignIn;
    }),
  ).rejects.toBe(redirectToSignIn);
});
