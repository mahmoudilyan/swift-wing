import type { LookupAddress } from 'node:dns';
import { request as requestHttp } from 'node:http';
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http';
import { request as requestHttps } from 'node:https';
import { isIP } from 'node:net';
import { pipeline } from 'node:stream';
import type { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { withoutEndSlashes } from '@swift-wing/shared';
import { failWhenAborted, findAllAddresses, pinTo } from '../safe-address.ts';
import type { FindAddresses } from '../safe-address.ts';
import { isPublicAddress } from '../webhook/is-public-address.ts';
import { decodeText } from './decode-text.ts';

export type PageRequest = {
  url: string;
  userAgent: string;
  signal: AbortSignal;
  allowsPrivate?: boolean;
  findAddresses?: FindAddresses;
  maximumBytes?: number;
  mostRedirects?: number;
  enter?: (host: string, addresses: readonly string[]) => Promise<boolean>;
};

export type Page = {
  kind: 'page';
  url: string;
  status: number;
  headers: IncomingHttpHeaders;
  addresses: readonly string[];
  text: string;
  isCut: boolean;
};

export type PageAnswer =
  | Page
  | { kind: 'no_domain' }
  | { kind: 'refused_address' }
  | { kind: 'no_answer' }
  | { kind: 'kept_out' };

type Failure = Exclude<PageAnswer, Page>;
type Refusal = { kind: string };
type Refuse<Answer extends Refusal> = (url: string) => Promise<Answer | undefined>;
type Target = { url: URL; host: string };
type Opened = { response: IncomingMessage; addresses: string[] };

const largestPageBytes = 2 * 1024 * 1024;
const largestHeaderBytes = 64 * 1024;
const missingDomainCodes: readonly unknown[] = ['ENOTFOUND', 'ENODATA'];
const decoders = new Map<
  string,
  () => ReturnType<typeof createGunzip | typeof createBrotliDecompress>
>([
  ['br', createBrotliDecompress],
  ['deflate', createInflate],
  ['gzip', createGunzip],
  ['x-gzip', createGunzip],
]);

export function readUserAgent(appUrl: string | undefined) {
  const address = appUrl?.trim() ?? '';
  return address === '' ? 'SwiftwingBot/1.0' : `SwiftwingBot/1.0 (+${withoutEndSlashes(address)})`;
}

function readTarget(text: string, base: string | undefined, allowsPrivate: boolean) {
  const url = URL.parse(text, base);
  if (url === null || !['http:', 'https:'].includes(url.protocol)) {
    return undefined;
  }
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '');
  const isPlain = url.username === '' && url.password === '';
  const isAllowed = allowsPrivate || (url.port === '' && isIP(host) === 0);
  return isPlain && isAllowed ? { url, host } : undefined;
}

function isMissingDomain(error: unknown) {
  return error instanceof Error && 'code' in error && missingDomainCodes.includes(error.code);
}

async function findSafeAddresses(
  host: string,
  { allowsPrivate = false, findAddresses = findAllAddresses, signal }: PageRequest,
): Promise<readonly LookupAddress[] | Failure> {
  const silence = failWhenAborted(signal);
  silence.catch(() => undefined);
  try {
    const addresses = await Promise.race([findAddresses(host), silence]);
    const isSafe =
      allowsPrivate || addresses.every(({ address }) => isPublicAddress(address.toLowerCase()));
    if (addresses.length === 0) {
      return { kind: 'no_domain' };
    }
    return isSafe ? addresses : { kind: 'refused_address' };
  } catch (error) {
    return { kind: isMissingDomain(error) ? 'no_domain' : 'no_answer' };
  }
}

function send(
  { url }: Target,
  addresses: readonly LookupAddress[],
  { signal, userAgent }: PageRequest,
) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    const start = url.protocol === 'https:' ? requestHttps : requestHttp;
    start(
      url,
      {
        agent: false,
        lookup: pinTo(addresses),
        maxHeaderSize: largestHeaderBytes,
        signal,
        headers: {
          accept: 'text/html,application/xhtml+xml,*/*;q=0.5',
          'accept-encoding': 'gzip, br',
          'accept-language': 'ar,en;q=0.8',
          'user-agent': userAgent,
        },
      },
      resolve,
    )
      .on('error', reject)
      .on('close', () => {
        reject(new Error('The connection ended without an answer'));
      })
      .end();
  });
}

function openBody(response: IncomingMessage): Readable {
  const decoder = decoders.get(response.headers['content-encoding']?.trim().toLowerCase() ?? '');
  return decoder === undefined ? response : pipeline(response, decoder(), () => undefined);
}

async function readBody(response: IncomingMessage, maximumBytes: number, signal: AbortSignal) {
  const chunks: Buffer[] = [];
  let size = 0;
  const body: AsyncIterable<Uint8Array> = openBody(response);
  try {
    for await (const bytes of body) {
      chunks.push(Buffer.from(bytes).subarray(0, maximumBytes - size));
      size += bytes.length;
      if (size > maximumBytes) {
        return { bytes: Buffer.concat(chunks), isCut: true };
      }
    }
    return { bytes: Buffer.concat(chunks), isCut: signal.aborted };
  } catch {
    return { bytes: Buffer.concat(chunks), isCut: true };
  }
}

async function openTarget(target: Target, request: PageRequest): Promise<Opened | Failure> {
  const addresses = await findSafeAddresses(target.host, request);
  if ('kind' in addresses) {
    return addresses;
  }
  const found = addresses.map(({ address }) => address);
  if (request.enter !== undefined && !(await request.enter(target.host, found))) {
    return { kind: 'kept_out' };
  }
  try {
    const response = await send(target, addresses, request);
    response.on('error', () => undefined);
    return { response, addresses: found };
  } catch {
    return { kind: 'no_answer' };
  }
}

function findRedirect({ headers, statusCode = 0 }: IncomingMessage) {
  return statusCode >= 300 && statusCode < 400 ? headers.location : undefined;
}

async function readPage(
  { url }: Target,
  { addresses, response }: Opened,
  { maximumBytes = largestPageBytes, signal }: PageRequest,
): Promise<Page> {
  const { bytes, isCut } = await readBody(response, maximumBytes, signal);
  return {
    kind: 'page',
    url: url.href,
    status: response.statusCode ?? 0,
    headers: response.headers,
    addresses,
    text: decodeText(bytes, response.headers['content-type']),
    isCut,
  };
}

async function follow<Answer extends Refusal>(
  address: string,
  base: string | undefined,
  { refuse, request }: { refuse: Refuse<Answer>; request: PageRequest },
  redirectsLeft: number,
): Promise<PageAnswer | Answer> {
  const target = readTarget(address, base, request.allowsPrivate ?? false);
  if (target === undefined) {
    return { kind: 'refused_address' };
  }
  const opened = (await refuse(target.url.href)) ?? (await openTarget(target, request));
  if (!('response' in opened)) {
    const isMovedAway = base !== undefined && opened.kind === 'no_domain';
    return isMovedAway ? { kind: 'no_answer' } : opened;
  }
  const location = findRedirect(opened.response);
  if (location === undefined) {
    return readPage(target, opened, request);
  }
  opened.response.destroy();
  return redirectsLeft === 0
    ? { kind: 'no_answer' }
    : follow(location, target.url.href, { refuse, request }, redirectsLeft - 1);
}

export function fetchUnlessRefused<Answer extends Refusal>(
  request: PageRequest,
  refuse: Refuse<Answer>,
): Promise<PageAnswer | Answer> {
  return follow(request.url, undefined, { refuse, request }, request.mostRedirects ?? 3);
}

export function fetchPage(request: PageRequest): Promise<PageAnswer> {
  return fetchUnlessRefused<never>(request, () => Promise.resolve(undefined));
}
