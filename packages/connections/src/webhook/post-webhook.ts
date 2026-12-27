import { lookup as lookUpHost } from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import { once } from 'node:events';
import { request as requestHttp } from 'node:http';
import type { IncomingMessage, RequestOptions } from 'node:http';
import { request as requestHttps } from 'node:https';
import { isIP } from 'node:net';
import type { LookupFunction } from 'node:net';
import { readRetryAfterMs } from '../http.ts';
import { isPublicAddress } from './is-public-address.ts';

export type FindAddresses = (host: string) => Promise<readonly LookupAddress[]>;

export type WebhookRequest = {
  url: string;
  headers: Readonly<Record<string, string>>;
  body: string;
  allowsPrivate: boolean;
  findAddresses?: FindAddresses;
  now?: () => Date;
  timeoutMs?: number;
};

export type WebhookResult =
  | { outcome: 'delivered' | 'refused'; httpStatus: number }
  | { outcome: 'blocked' }
  | {
      outcome: 'no_answer';
      isUnsent: boolean;
      httpStatus: number | undefined;
      retryAfterMs: number | undefined;
    };

const answerTimeoutMs = 10_000;
const passingStatuses = new Set([408, 425, 429]);

const findAllAddresses: FindAddresses = (host) => lookUpHost(host, { all: true });

function readTarget(text: string, allowsPrivate: boolean) {
  const url = URL.parse(text);
  if (url?.username !== '' || url.password !== '') {
    return undefined;
  }
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  const isAllowed = allowsPrivate
    ? ['http:', 'https:'].includes(url.protocol)
    : url.protocol === 'https:' && isIP(host) === 0;
  return isAllowed ? { url, host } : undefined;
}

function pinTo(addresses: readonly LookupAddress[]): LookupFunction {
  const [first] = addresses;
  return (_host, { all }, answer) => {
    if (all) {
      answer(null, [...addresses]);
    } else {
      answer(null, first?.address ?? '', first?.family);
    }
  };
}

async function failWhenAborted(signal: AbortSignal): Promise<never> {
  await once(signal, 'abort');
  throw new Error('The time to answer is over');
}

function post({ url, body, ...options }: RequestOptions & { url: URL; body: string }) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    const send = url.protocol === 'https:' ? requestHttps : requestHttp;
    send(url, { ...options, method: 'POST', agent: false }, resolve)
      .once('error', reject)
      .end(body);
  });
}

function readAnswer(response: IncomingMessage, now: Date): WebhookResult {
  const httpStatus = response.statusCode ?? 0;
  const retryAfter = response.headers['retry-after'];
  response.once('error', () => undefined);
  response.destroy();
  if (httpStatus >= 200 && httpStatus < 300) {
    return { outcome: 'delivered', httpStatus };
  }
  if (httpStatus < 500 && !passingStatuses.has(httpStatus)) {
    return { outcome: 'refused', httpStatus };
  }
  return {
    outcome: 'no_answer',
    isUnsent: httpStatus === 429,
    httpStatus,
    retryAfterMs: readRetryAfterMs(
      new Headers(retryAfter === undefined ? {} : { 'retry-after': retryAfter }),
      now,
    ),
  };
}

export async function postWebhook({
  allowsPrivate,
  body,
  findAddresses = findAllAddresses,
  headers,
  now = () => new Date(),
  timeoutMs = answerTimeoutMs,
  url: text,
}: WebhookRequest): Promise<WebhookResult> {
  const target = readTarget(text, allowsPrivate);
  if (target === undefined) {
    return { outcome: 'blocked' };
  }
  const { host, url } = target;
  const signal = AbortSignal.timeout(timeoutMs);
  const silence = failWhenAborted(signal);
  silence.catch(() => undefined);
  let isUnsent = true;
  try {
    const addresses = await Promise.race([findAddresses(host), silence]);
    if (!allowsPrivate && !addresses.every(({ address }) => isPublicAddress(address))) {
      return { outcome: 'blocked' };
    }
    const answer = post({
      url,
      body,
      signal,
      lookup: pinTo(addresses),
      headers: {
        ...headers,
        'content-length': String(Buffer.byteLength(body)),
      },
    });
    isUnsent = false;
    return readAnswer(await answer, now());
  } catch {
    return { outcome: 'no_answer', isUnsent, httpStatus: undefined, retryAfterMs: undefined };
  }
}
