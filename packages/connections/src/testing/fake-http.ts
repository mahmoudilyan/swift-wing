import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import type { z } from 'zod';
import type { PlatformName } from '../platform-error.ts';

export type FakeRequest = {
  platform: PlatformName;
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Readonly<Record<string, string>>;
  body: string;
  accessToken: string | undefined;
};

export type FakeAnswer = {
  status: number;
  body?: unknown;
  headers?: Readonly<Record<string, string>>;
};

export type FakeRoute = {
  method: string;
  path: RegExp;
  answer: (request: FakeRequest, ...parts: string[]) => FakeAnswer;
};

export type Interruption = {
  platform: PlatformName;
  path: RegExp;
  method?: string;
  times?: number;
  delayMs?: number;
  isChangeMade?: boolean;
  answer?: FakeAnswer | 'connection_lost';
};

type OpenInterruption = Interruption & { timesLeft: number };

const slugs = new Map<string, PlatformName>([
  ['linkedin', 'linkedin'],
  ['meta', 'meta'],
  ['google-ads', 'google_ads'],
  ['hubspot', 'hubspot'],
  ['slack', 'slack'],
  ['calendly', 'calendly'],
]);

export function buildPlatformUrl(serverUrl: string, platform: PlatformName) {
  return `${serverUrl}/${platform.replace('_', '-')}`;
}

export function readForm(request: FakeRequest) {
  return new URLSearchParams(request.body);
}

export function readJsonBody<Schema extends z.ZodType>(
  request: FakeRequest,
  schema: Schema,
): z.output<Schema> | undefined {
  try {
    return schema.safeParse(JSON.parse(request.body)).data;
  } catch {
    return undefined;
  }
}

export function redirectTo(location: string): FakeAnswer {
  return { status: 302, headers: { location } };
}

async function readBody(incoming: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) {
    if (Buffer.isBuffer(chunk)) chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function readHeaders(incoming: IncomingMessage) {
  return Object.fromEntries(
    Object.entries(incoming.headers).map(([name, value]) => [
      name,
      Array.isArray(value) ? value.join(', ') : (value ?? ''),
    ]),
  );
}

async function readRequest(incoming: IncomingMessage): Promise<FakeRequest | undefined> {
  const url = new URL(incoming.url ?? '/', 'http://fake');
  const [, slug = '', ...rest] = url.pathname.split('/');
  const platform = slugs.get(slug);
  const body = await readBody(incoming);
  if (!platform) return undefined;
  const headers = readHeaders(incoming);
  return {
    platform,
    method: incoming.method ?? 'GET',
    path: `/${rest.join('/')}`,
    query: url.searchParams,
    headers,
    body,
    accessToken: /^Bearer (.+)$/.exec(headers['authorization'] ?? '')?.[1],
  };
}

function sendAnswer(response: ServerResponse, { status, body, headers }: FakeAnswer) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

export async function startFakeServer({
  port,
  routes,
}: {
  port: number;
  routes: Readonly<Record<PlatformName, readonly FakeRoute[]>>;
}) {
  const requests: FakeRequest[] = [];
  const interruptions: OpenInterruption[] = [];

  function answerAsUsual(request: FakeRequest): FakeAnswer {
    for (const route of routes[request.platform]) {
      const match = route.method === request.method ? route.path.exec(request.path) : null;
      if (match) return route.answer(request, ...match.slice(1).map(decodeURIComponent));
    }
    return { status: 404, body: { message: 'The fake platform has no such address' } };
  }

  function takeInterruption({ platform, method, path }: FakeRequest) {
    const found = interruptions.find(
      (interruption) =>
        interruption.timesLeft > 0 &&
        interruption.platform === platform &&
        (interruption.method ?? method) === method &&
        interruption.path.test(path),
    );
    if (found) found.timesLeft -= 1;
    return found;
  }

  async function answer(request: FakeRequest): Promise<FakeAnswer | 'connection_lost'> {
    const interruption = takeInterruption(request);
    if (!interruption) return answerAsUsual(request);
    if (interruption.delayMs) await wait(interruption.delayMs);
    if (interruption.answer === undefined) return answerAsUsual(request);
    if (interruption.isChangeMade) answerAsUsual(request);
    return interruption.answer;
  }

  async function handle(incoming: IncomingMessage, response: ServerResponse) {
    const request = await readRequest(incoming);
    if (!request) {
      sendAnswer(response, { status: 404 });
      return;
    }
    requests.push(request);
    const result = await answer(request);
    if (result === 'connection_lost') response.destroy();
    else sendAnswer(response, result);
  }

  const server = createServer((incoming, response) => {
    handle(incoming, response).catch((error: unknown) => {
      sendAnswer(response, { status: 500, body: { message: String(error) } });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No port for the fake');

  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    interrupt: (interruption: Interruption) => {
      interruptions.push({ ...interruption, timesLeft: interruption.times ?? 1 });
    },
    clearInterruptions: () => {
      interruptions.length = 0;
    },
    stop: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    },
  };
}
