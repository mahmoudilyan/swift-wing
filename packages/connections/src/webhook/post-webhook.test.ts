import { createServer } from 'node:http';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import type { FindAddresses } from '../safe-address.ts';
import { isPublicAddress } from './is-public-address.ts';
import { postWebhook } from './post-webhook.ts';
import type { WebhookRequest } from './post-webhook.ts';
import { createSigningSecret, signWebhook } from './sign-webhook.ts';
import { readWebhookSettings } from './webhook-settings.ts';

type Received = { url: string | undefined; headers: IncomingHttpHeaders; body: string };

const received: Received[] = [];
let answer = (response: ServerResponse) => {
  response.end();
};
const server = createServer((request, response) => {
  void text(request).then((body) => {
    received.push({ url: request.url, headers: request.headers, body });
    answer(response);
  });
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
const port = typeof address === 'object' ? (address?.port ?? 0) : 0;

const findLocal: FindAddresses = () => Promise.resolve([{ address: '127.0.0.1', family: 4 }]);

beforeEach(() => {
  received.length = 0;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

function answerWith(status: number, headers: Record<string, string> = {}, body = '') {
  answer = (response) => {
    response.writeHead(status, headers).end(body);
  };
}

function post(change: Partial<WebhookRequest> = {}) {
  return postWebhook({
    url: `http://hooks.example.com:${String(port)}/in?list=1`,
    headers: { 'swiftwing-id': 'send-1' },
    body: '{"name":"Zoë"}',
    allowsPrivate: true,
    findAddresses: findLocal,
    ...change,
  });
}

test('posts the body to the address that was looked up, and to no other', async () => {
  answerWith(204);
  const findAddresses = vi
    .fn<FindAddresses>()
    .mockResolvedValueOnce([{ address: '127.0.0.1', family: 4 }])
    .mockResolvedValue([{ address: '127.0.0.2', family: 4 }]);

  expect(await post({ findAddresses })).toEqual({ outcome: 'delivered', httpStatus: 204 });

  expect(findAddresses).toHaveBeenCalledExactlyOnceWith('hooks.example.com');
  expect(received).toMatchObject([
    {
      url: '/in?list=1',
      body: '{"name":"Zoë"}',
      headers: {
        host: `hooks.example.com:${String(port)}`,
        'swiftwing-id': 'send-1',
      },
    },
  ]);
});

test.each([302, 307, 400, 404, 410])(
  'takes status %i as a refusal, and never follows',
  async (status) => {
    answerWith(status, { location: `http://127.0.0.1:${String(port)}/elsewhere` });

    expect(await post()).toEqual({ outcome: 'refused', httpStatus: status });
    expect(received).toHaveLength(1);
  },
);

test.each([408, 425, 429, 500, 503])('tries again after status %i', async (status) => {
  answerWith(status, { 'retry-after': '7' });

  expect(await post()).toEqual({
    outcome: 'no_answer',
    isUnsent: status === 429,
    httpStatus: status,
    retryAfterMs: 7000,
  });
});

test('stops reading a long answer and gives up on a silent server', async () => {
  answer = (response) => {
    response.writeHead(200);
    response.write('x'.repeat(100_000));
  };
  expect(await post()).toEqual({ outcome: 'delivered', httpStatus: 200 });

  answer = () => undefined;
  expect(await post({ timeoutMs: 100 })).toMatchObject({ outcome: 'no_answer', isUnsent: false });
  expect(
    await post({ timeoutMs: 100, findAddresses: () => new Promise(() => undefined) }),
  ).toMatchObject({ outcome: 'no_answer', isUnsent: true });
  expect(await post({ findAddresses: () => Promise.reject(new Error('ENOTFOUND')) })).toMatchObject(
    { outcome: 'no_answer', isUnsent: true },
  );
});

test('gives up on a server that changes the protocol', async () => {
  answer = (response) => {
    response.socket?.write(
      'HTTP/1.1 101 Switching Protocols\r\nupgrade: other\r\nconnection: upgrade\r\n\r\n',
    );
  };
  expect(await post()).toMatchObject({ outcome: 'no_answer', isUnsent: false });
}, 5000);

test.each([
  '127.0.0.1',
  '10.0.0.1',
  '169.254.169.254',
  '172.31.0.9',
  '192.168.1.1',
  '100.64.0.1',
  '0.0.0.0',
  '::1',
  '::',
  'fc00::1',
  'fd12:3456::1',
  'fe80::1',
  '::ffff:127.0.0.1',
  '::ffff:7f00:1',
  '64:ff9b::7f00:1',
  '2002:7f00:1::',
])('never connects to a host that leads to %s', async (privateAddress) => {
  answerWith(204);
  const url = `https://hooks.example.com:${String(port)}/`;
  const found = [
    { address: '93.184.216.34', family: 4 },
    { address: privateAddress, family: privateAddress.includes(':') ? 6 : 4 },
  ];

  expect(
    await post({ url, allowsPrivate: false, findAddresses: () => Promise.resolve(found) }),
  ).toEqual({ outcome: 'blocked' });
  expect(isPublicAddress(privateAddress)).toBe(false);
  expect(received).toEqual([]);
});

test.each([
  'http://hooks.example.com/',
  'https://127.0.0.1/',
  'https://2130706433/',
  'https://0x7f.1/',
  'https://[::1]/',
  'https://ada:secret@hooks.example.com/',
  'ftp://hooks.example.com/',
  'not an address',
])('refuses the address %s without looking anything up', async (url) => {
  const findAddresses = vi.fn<FindAddresses>();

  expect(await post({ url, allowsPrivate: false, findAddresses })).toEqual({ outcome: 'blocked' });
  expect(findAddresses).not.toHaveBeenCalled();
});

test('knows addresses on the internet', () => {
  expect(['93.184.216.34', '1.1.1.1', '2606:4700::1111'].map(isPublicAddress)).toEqual([
    true,
    true,
    true,
  ]);
  expect(isPublicAddress('hooks.example.com')).toBe(false);
});

test('signs the time and the body with a secret of the workspace', () => {
  const secret = createSigningSecret('k'.repeat(32), 'workspace-1');

  expect(secret).toMatch(/^whsec_[\w-]{43}$/);
  expect(createSigningSecret('k'.repeat(32), 'workspace-2')).not.toBe(secret);
  const signature = signWebhook({ secret, timestamp: '1798372800', body: '{}' });
  expect(signature).toMatch(/^sha256=[\da-f]{64}$/);
  expect(signWebhook({ secret, timestamp: '1798372801', body: '{}' })).not.toBe(signature);
});

test('reads the settings and refuses a short key without repeating it', () => {
  expect(readWebhookSettings({})).toEqual({ signingKey: undefined, allowsPrivate: false });
  expect(
    readWebhookSettings({
      AUTOMATION_SIGNING_KEY: 'k'.repeat(32),
      AUTOMATION_ALLOW_PRIVATE_WEBHOOKS: 'true',
    }),
  ).toEqual({ signingKey: 'k'.repeat(32), allowsPrivate: true });
  expect(() => readWebhookSettings({ AUTOMATION_SIGNING_KEY: 'too-short' })).toThrow(
    /AUTOMATION_SIGNING_KEY(?!.*too-short)/s,
  );
});
