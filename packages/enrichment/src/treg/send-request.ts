import type { TregSettings } from './outcomes.ts';

type NamedParameters = Readonly<Record<string, unknown>>;
export type TregParameters =
  | { method: 'GET'; parameters: NamedParameters }
  | { method: 'POST'; parameters: NamedParameters | readonly unknown[] };

export type TregRequest = TregParameters & {
  path: string;
  timeoutMs: number;
  workspaceId: string | null;
  idempotencyKey?: string | undefined;
  maximumMicros?: number;
  isPublic?: boolean;
  isFresh?: boolean;
};

export type AnswerBody = { kind: 'json'; value: unknown } | { kind: 'unreadable' };
export type TregAnswer = { kind: 'answer'; status: number; headers: Headers; body: AnswerBody };
export type NoAnswer = { kind: 'unreachable' | 'timed_out' | 'connection_lost' };

const maximumBodyBytes = 2 * 1024 * 1024;
const unsentCodes = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

function buildHeaders(settings: TregSettings, request: TregRequest) {
  const headers = new Headers({ Accept: 'application/json' });
  const optional = {
    'X-Treg-Token': request.isPublic === true ? undefined : settings.token,
    'X-Treg-Meta': request.workspaceId === null ? undefined : `workspace=${request.workspaceId}`,
    'Idempotency-Key': request.idempotencyKey,
    'X-Treg-Route-Max-Cost':
      request.maximumMicros === undefined
        ? undefined
        : (request.maximumMicros / 1_000_000).toFixed(6),
    'Cache-Control': request.isFresh === true ? 'no-cache' : undefined,
    'Content-Type': request.method === 'POST' ? 'application/json' : undefined,
  };
  for (const [name, value] of Object.entries(optional)) {
    if (value !== undefined) {
      headers.set(name, value);
    }
  }
  return headers;
}

function buildRequest(settings: TregSettings, request: TregRequest, signal: AbortSignal) {
  const url = new URL(request.path, settings.url);
  if (request.method === 'GET') {
    for (const [name, value] of Object.entries(request.parameters)) {
      url.searchParams.set(name, String(value));
    }
  }
  return new Request(url, {
    method: request.method,
    headers: buildHeaders(settings, request),
    redirect: 'error',
    signal,
    ...(request.method === 'POST' ? { body: JSON.stringify(request.parameters) } : {}),
  });
}

async function readText({ body }: Response, signal: AbortSignal) {
  signal.throwIfAborted();
  const stream: ReadableStream<Uint8Array<ArrayBuffer>> | null = body;
  const reader = stream?.getReader();
  const stop = () => {
    reader?.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', stop, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let part = await reader?.read(); part?.done === false; part = await reader?.read()) {
    size += part.value.byteLength;
    if (size > maximumBodyBytes) {
      stop();
      return undefined;
    }
    chunks.push(part.value);
  }
  signal.throwIfAborted();
  return Buffer.concat(chunks).toString('utf8');
}

function parseBody(text: string | undefined): AnswerBody {
  try {
    return text === undefined ? { kind: 'unreadable' } : { kind: 'json', value: JSON.parse(text) };
  } catch {
    return { kind: 'unreadable' };
  }
}

function findNetworkError(error: unknown): { code: string; isLater: boolean } | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  if ('code' in error && typeof error.code === 'string') {
    const isLater = 'syscall' in error && ['read', 'write'].includes(String(error.syscall));
    return { code: error.code, isLater };
  }
  return findNetworkError(error.cause);
}

function classifyError(error: unknown, signal: AbortSignal, hasStarted: boolean): NoAnswer {
  if (signal.aborted) {
    return { kind: 'timed_out' };
  }
  const { code, isLater } = findNetworkError(error) ?? { code: '', isLater: false };
  const isConnectError = unsentCodes.has(code) || /^(CERT_|ERR_TLS_|ERR_SSL_)/.test(code);
  const wasNeverSent = isConnectError && !isLater && !hasStarted;
  return { kind: wasNeverSent ? 'unreachable' : 'connection_lost' };
}

export async function sendRequest(
  settings: TregSettings,
  request: TregRequest,
): Promise<TregAnswer | NoAnswer> {
  const signal = AbortSignal.timeout(request.timeoutMs);
  const message = buildRequest(settings, request, signal);
  let hasStarted = false;
  try {
    const response = await settings.fetch(message);
    hasStarted = true;
    const text = await readText(response, signal);
    return {
      kind: 'answer',
      status: response.status,
      headers: response.headers,
      body: parseBody(text),
    };
  } catch (error) {
    return classifyError(error, signal, hasStarted);
  }
}
