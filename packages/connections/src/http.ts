import type { z } from 'zod';
import { PlatformError } from './platform-error.ts';
import type { PlatformErrorKind, PlatformName } from './platform-error.ts';

export type PlatformReport = {
  platform: PlatformName;
  operation: string;
  event: 'api_version_ended' | 'entries_refused' | 'unexpected_answer';
  count: number | undefined;
  platformCode: string | undefined;
};

export type PlatformDependencies = {
  fetch: typeof globalThis.fetch;
  now: () => Date;
  report?: (report: PlatformReport) => void;
};

export type PlatformAnswer = {
  status: number;
  headers: Headers;
  body: unknown;
};

export type Problem = {
  kind: PlatformErrorKind;
  platformCode?: string | undefined;
  retryAfterMs?: number | undefined;
};

export type ReadProblem = (input: {
  operation: string;
  answer: PlatformAnswer;
  now: Date;
}) => Problem | undefined;

export type PlatformRequest<Schema extends z.ZodType> = {
  operation: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  url: URL;
  accessToken?: string;
  headers?: Readonly<Record<string, string>>;
  form?: Readonly<Record<string, string | undefined>>;
  json?: unknown;
  timeoutMs?: number;
  schema: Schema;
};

export type Send = <Schema extends z.ZodType>(
  request: PlatformRequest<Schema>,
) => Promise<{ data: z.output<Schema>; status: number; headers: Headers }>;

export const signInTimeoutMs = 10_000;
export const notReachedCode = 'not_reached';

const callTimeoutMs = 30_000;
const notReachedCauses = new Set([
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENOTFOUND',
  'UND_ERR_CONNECT_TIMEOUT',
]);

export function readRetryAfterMs(headers: Headers, now: Date) {
  const value = headers.get('retry-after')?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now.getTime());
}

const kindsByStatus = new Map<number, PlatformErrorKind>([
  [401, 'signed_out'],
  [403, 'no_permission'],
  [404, 'not_found'],
  [408, 'temporary'],
  [429, 'rate_limited'],
]);

export function readHttpProblem(answer: PlatformAnswer, now: Date): Problem | undefined {
  if (answer.status >= 200 && answer.status < 300) return undefined;
  const isRedirect = answer.status < 400;
  const isServerProblem = answer.status >= 500;
  const kind =
    kindsByStatus.get(answer.status) ?? (isRedirect || isServerProblem ? 'temporary' : 'refused');
  return { kind, retryAfterMs: readRetryAfterMs(answer.headers, now) };
}

function readCauseCode(error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;
  if (typeof cause !== 'object' || cause === null || !('code' in cause)) return undefined;
  return typeof cause.code === 'string' ? cause.code : undefined;
}

function nameFailure(error: unknown) {
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'timeout';
  return notReachedCauses.has(readCauseCode(error) ?? '') ? notReachedCode : 'connection_lost';
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function buildBody({ form, json }: Pick<PlatformRequest<z.ZodType>, 'form' | 'json'>) {
  if (form) {
    const fields = new URLSearchParams();
    for (const [name, value] of Object.entries(form)) {
      if (value !== undefined) fields.set(name, value);
    }
    return {
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: fields.toString(),
    };
  }
  if (json === undefined) return { headers: {} };
  return {
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(json),
  };
}

export function createSend({
  platform,
  dependencies,
  readProblem,
}: {
  platform: PlatformName;
  dependencies: PlatformDependencies;
  readProblem: ReadProblem;
}): Send {
  async function call(request: PlatformRequest<z.ZodType>): Promise<PlatformAnswer> {
    const { headers, body } = buildBody(request);
    const authorization =
      request.accessToken === undefined ? {} : { authorization: `Bearer ${request.accessToken}` };
    try {
      const response = await dependencies.fetch(request.url, {
        method: request.method ?? 'GET',
        headers: { accept: 'application/json', ...headers, ...authorization, ...request.headers },
        redirect: 'manual',
        signal: AbortSignal.timeout(request.timeoutMs ?? callTimeoutMs),
        ...(body === undefined ? {} : { body }),
      });
      return {
        status: response.status,
        headers: response.headers,
        body: readJson(await response.text()),
      };
    } catch (error) {
      throw new PlatformError({
        kind: 'temporary',
        platform,
        operation: request.operation,
        platformCode: nameFailure(error),
      });
    }
  }

  return async (request) => {
    const { operation } = request;
    const answer = await call(request);
    const problem = readProblem({ operation, answer, now: dependencies.now() });
    if (problem) {
      throw new PlatformError({ ...problem, platform, operation, httpStatus: answer.status });
    }
    const parsed = request.schema.safeParse(answer.body);
    if (!parsed.success) {
      const platformCode = 'unexpected_answer';
      dependencies.report?.({
        platform,
        operation,
        event: 'unexpected_answer',
        count: undefined,
        platformCode: undefined,
      });
      throw new PlatformError({
        kind: 'temporary',
        platform,
        operation,
        platformCode,
        httpStatus: answer.status,
      });
    }
    return { data: parsed.data, status: answer.status, headers: answer.headers };
  };
}
