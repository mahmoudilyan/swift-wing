import { maximumCalendlyBytes } from '@swift-wing/shared';
import { afterEach, expect, test, vi } from 'vitest';
import { forwardToApi } from '../call-api.server.ts';
import { action, loader } from './calendly-webhook.ts';

vi.mock('../call-api.server.ts', () => ({ forwardToApi: vi.fn() }));

const subscriptionId = '0193b4c0-0000-7000-8000-000000000001';

afterEach(() => {
  vi.mocked(forwardToApi).mockReset();
});

function send(body: BodyInit | null, method = 'POST') {
  const request = new Request(`https://app.example.com/webhooks/calendly/${subscriptionId}`, {
    ...{ method, body },
    headers: { 'calendly-webhook-signature': 't=1,v1=ab', cookie: 'secret', 'x-more': 'more' },
  });
  return action({ request, params: { subscriptionId } });
}

test('passes on the untouched body with its signature, and the answer', async () => {
  vi.mocked(forwardToApi).mockResolvedValue(new Response('{}', { status: 410 }));
  const bytes = Uint8Array.from([0x7b, 0xff, 0x20, 0x0a, 0x7d]);

  expect((await send(bytes)).status).toBe(410);

  const [path, init] = vi.mocked(forwardToApi).mock.lastCall ?? [];
  expect(path).toBe(`/webhooks/calendly/${subscriptionId}`);
  expect(new Uint8Array(await new Response(init?.body).arrayBuffer())).toEqual(bytes);
  expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
    'content-type': 'application/json',
    'calendly-webhook-signature': 't=1,v1=ab',
  });
});

test('refuses other methods and messages that are too large', async () => {
  expect(loader().status).toBe(405);
  expect((await send('{}', 'PUT')).status).toBe(405);
  expect((await send('x'.repeat(maximumCalendlyBytes + 1))).status).toBe(413);
  expect(forwardToApi).not.toHaveBeenCalled();
});

test('lets Calendly try again when the API does not answer', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(forwardToApi).mockRejectedValue(new Error('gone'));
  expect((await send('{}')).status).toBe(502);
});
