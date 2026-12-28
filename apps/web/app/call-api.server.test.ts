import { RouterContextProvider } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { submitToApi } from './call-api.server.ts';

vi.mock('@clerk/react-router/server', () => ({
  getAuth: () => Promise.resolve({ getToken: () => Promise.resolve('token') }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

function submit(answer: Response) {
  vi.stubGlobal('fetch', () => Promise.resolve(answer));
  const url = new URL('http://127.0.0.1/ads');
  return submitToApi(
    {
      context: new RouterContextProvider(),
      params: {},
      pattern: '/ads',
      request: new Request(url),
      url,
    },
    { failure: 'It did not work.', path: '/audiences', schema: z.unknown() },
  );
}

test.each([202, 204])('takes an answer of %i without a body for a success', async (status) => {
  expect(await submit(new Response(null, { status }))).toEqual({ value: undefined });
});

test('passes on what the API says is wrong', async () => {
  const problem = { error: 'Resume the sync first.', code: 'cannot_sync' };
  expect(await submit(Response.json(problem, { status: 409 }))).toEqual(problem);
});

test('says that it did not work when the answer cannot be read', async () => {
  vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
  expect(await submit(new Response('<html>', { status: 502 }))).toEqual({
    error: 'It did not work.',
  });
});
