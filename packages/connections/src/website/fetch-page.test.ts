import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import type { FindAddresses } from '../safe-address.ts';
import { fetchPage, readUserAgent } from './fetch-page.ts';
import type { PageRequest } from './fetch-page.ts';

const asked: IncomingMessage[] = [];
let answer = (_request: IncomingMessage, response: ServerResponse) => {
  response.end();
};
const server = createServer((request, response) => {
  asked.push(request);
  answer(request, response);
});
await new Promise<void>((resolve) => {
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
const port = typeof address === 'object' ? (address?.port ?? 0) : 0;
const site = `http://shop.example:${String(port)}`;
const findLocal: FindAddresses = () => Promise.resolve([{ address: '127.0.0.1', family: 4 }]);

beforeEach(() => {
  asked.length = 0;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

function open(change: Partial<PageRequest> = {}) {
  return fetchPage({
    url: `${site}/`,
    userAgent: 'SwiftwingBot/1.0',
    signal: AbortSignal.timeout(5000),
    allowsPrivate: true,
    findAddresses: findLocal,
    ...change,
  });
}

test('reads a page and says who is asking', async () => {
  answer = (_request, response) => {
    response.writeHead(200, { 'content-encoding': 'gzip', 'x-shop': 'yes' });
    response.end(gzipSync('<title>متجر</title>'));
  };

  expect(await open()).toMatchObject({
    kind: 'page',
    url: `${site}/`,
    status: 200,
    headers: { 'x-shop': 'yes' },
    addresses: ['127.0.0.1'],
    text: '<title>متجر</title>',
    isCut: false,
  });
  expect(asked[0]?.headers).toMatchObject({
    'user-agent': 'SwiftwingBot/1.0',
    host: `shop.example:${String(port)}`,
  });
  expect(asked[0]?.headers.cookie).toBeUndefined();
});

test('reads old Arabic encodings', async () => {
  answer = (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=windows-1256' });
    response.end(Buffer.from([0xe3, 0xca, 0xcc, 0xd1]));
  };
  expect(await open()).toMatchObject({ text: 'متجر' });

  answer = (_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=nothing' });
    response.end('shop');
  };
  expect(await open()).toMatchObject({ text: 'shop' });
});

test('keeps only the start of a long page, also when it is packed', async () => {
  const long = 'x'.repeat(50_000);
  for (const isPacked of [false, true]) {
    answer = (_request, response) => {
      response.writeHead(200, isPacked ? { 'content-encoding': 'gzip' } : {});
      response.end(isPacked ? gzipSync(long) : long);
    };
    const page = await open({ maximumBytes: 1000 });
    expect(page).toMatchObject({ kind: 'page', isCut: true, text: 'x'.repeat(1000) });
  }
});

test('keeps what arrived before a page broke off', async () => {
  answer = (_request, response) => {
    response.writeHead(200, { 'content-length': '100' });
    response.write('<title>Shop');
    setTimeout(() => response.destroy(), 50);
  };
  expect(await open()).toMatchObject({ kind: 'page', isCut: true, text: '<title>Shop' });
});

test('follows three redirects and no more', async () => {
  answer = ({ url }, response) => {
    const step = Number(url?.slice(1) ?? '0');
    response.writeHead(302, { location: `/${String(step + 1)}` }).end();
  };
  expect(await open()).toEqual({ kind: 'no_answer' });
  expect(asked.map(({ url }) => url)).toEqual(['/', '/1', '/2', '/3']);

  answer = ({ url }, response) => {
    if (url === '/ar') {
      response.end('here');
    } else {
      response.writeHead(301, { location: '/ar' }).end();
    }
  };
  expect(await open()).toMatchObject({ kind: 'page', url: `${site}/ar`, text: 'here' });
});

test('looks up every host again after a redirect, and refuses private ones', async () => {
  const findAddresses = vi.fn<FindAddresses>((host) =>
    Promise.resolve([
      { address: host === 'shop.example' ? '93.184.216.34' : '169.254.169.254', family: 4 },
    ]),
  );
  expect(
    await fetchPage({
      url: 'https://inside.example/',
      userAgent: 'test',
      signal: AbortSignal.timeout(1000),
      findAddresses,
    }),
  ).toEqual({ kind: 'refused_address' });

  answer = (_request, response) => {
    response.writeHead(302, { location: 'ftp://other.example/' }).end();
  };
  expect(await open()).toEqual({ kind: 'refused_address' });
});

test.each([
  'https://127.0.0.1/',
  'https://[::1]/',
  'https://shop.example:8443/',
  'https://ada:secret@shop.example/',
  'file:///etc/passwd',
  'nothing',
])('asks nobody for %s', async (url) => {
  const findAddresses = vi.fn<FindAddresses>();
  expect(await open({ url, allowsPrivate: false, findAddresses })).toEqual({
    kind: 'refused_address',
  });
  expect(findAddresses).not.toHaveBeenCalled();
});

test('tells a domain that does not exist from one that gives no answer', async () => {
  const failWith = (code: string) => () => Promise.reject(Object.assign(new Error(code), { code }));

  expect(await open({ findAddresses: failWith('ENOTFOUND') })).toEqual({ kind: 'no_domain' });
  expect(await open({ findAddresses: failWith('EAI_AGAIN') })).toEqual({ kind: 'no_answer' });
  answer = () => undefined;
  expect(await open({ signal: AbortSignal.timeout(100) })).toEqual({ kind: 'no_answer' });
  expect(
    await open({
      signal: AbortSignal.timeout(100),
      findAddresses: () => new Promise(() => undefined),
    }),
  ).toEqual({ kind: 'no_answer' });
});

test('names the server in the user agent when it has an address', () => {
  expect(readUserAgent('https://swiftwing.example/')).toBe(
    'SwiftwingBot/1.0 (+https://swiftwing.example)',
  );
  expect(readUserAgent(' ')).toBe('SwiftwingBot/1.0');
});

test('reads a page whose packing is named after a part of every object', async () => {
  for (const name of ['constructor', '__proto__', 'toString']) {
    answer = (_request, response) => {
      response.writeHead(200, { 'content-encoding': name }).end('shop');
    };
    expect(await open()).toMatchObject({ kind: 'page', text: 'shop' });
  }
});

test('waits for nobody who changes the protocol', async () => {
  answer = (_request, response) => {
    response.socket?.write(
      'HTTP/1.1 101 Switching Protocols\r\nupgrade: other\r\nconnection: upgrade\r\n\r\n',
    );
  };
  expect(await open({ signal: AbortSignal.timeout(500) })).toEqual({ kind: 'no_answer' });
}, 5000);

test('says that a page is not whole when the time ends in the middle of it', async () => {
  answer = (_request, response) => {
    response.socket?.write('HTTP/1.1 200 OK\r\n\r\n<title>Shop');
  };
  expect(await open({ signal: AbortSignal.timeout(500) })).toMatchObject({
    kind: 'page',
    isCut: true,
    text: '<title>Shop',
  });
});
