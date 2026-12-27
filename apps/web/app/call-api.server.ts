import { getAuth } from '@clerk/react-router/server';
import { errorSchema, parseEnvironment } from '@swift-wing/shared';
import type { WorkflowProblem } from '@swift-wing/shared';
import { data, redirect } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';
import { findReturnPath } from './find-return-path.ts';

const { API_URL } = parseEnvironment(
  z.object({ API_URL: z.url().default('http://127.0.0.1:3001') }),
  process.env,
);

type ApiRequest<Schema extends z.ZodType> = {
  path: string;
  schema: Schema;
  init?: RequestInit;
};

type ApiSubmission<Schema extends z.ZodType> = ApiRequest<Schema> & {
  failure: string;
  method?: 'DELETE' | 'PATCH' | 'POST' | 'PUT';
};

type ApiAnswer<Value> =
  | { value: Value; error?: never }
  | {
      value?: never;
      error: string;
      code?: string | undefined;
      count?: number | undefined;
      problems?: WorkflowProblem[] | undefined;
    };

export async function requireToken(args: LoaderFunctionArgs) {
  const { getToken } = await getAuth(args);
  const token = await getToken();
  if (token === null) {
    const page = findReturnPath(args.request, args.url);
    throw redirect(`/sign-in?${new URLSearchParams({ redirect_url: page }).toString()}`);
  }
  return token;
}

async function send(token: string, path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token}`);
  return fetch(new URL(path, API_URL), { ...init, headers });
}

async function readAnswer(response: Response) {
  const body: unknown = response.status === 204 ? undefined : await response.json();
  if (response.ok) {
    return { body };
  }
  const problem = errorSchema.parse(body);
  if (problem.code === 'workspace_deleted') {
    throw redirect('/workspace-deleted');
  }
  return { problem };
}

export async function loadFromApi<Schema extends z.ZodType>(
  args: LoaderFunctionArgs,
  { path, schema }: ApiRequest<Schema>,
) {
  const response = await send(await requireToken(args), path, { signal: args.request.signal });
  const { body, problem } = await readAnswer(response);
  if (problem !== undefined) {
    throw data(problem, { status: response.status, statusText: response.statusText });
  }
  return schema.parse(body);
}

export async function submitToApi<Schema extends z.ZodType>(
  args: LoaderFunctionArgs,
  { failure, method = 'POST', path, schema, init }: ApiSubmission<Schema>,
): Promise<ApiAnswer<z.output<Schema>>> {
  const token = await requireToken(args);
  try {
    const response = await send(token, path, { method, ...init });
    const { body, problem } = await readAnswer(response);
    return problem ?? { value: schema.parse(body) };
  } catch (error) {
    if (error instanceof Response) {
      throw error;
    }
    console.error(error);
    return { error: failure };
  }
}

export async function openFromApi(args: LoaderFunctionArgs, path: string, init: RequestInit) {
  return send(await requireToken(args), path, init);
}

export function writeJson(value: object): RequestInit {
  return { body: JSON.stringify(value), headers: { 'content-type': 'application/json' } };
}

export function forwardToApi(path: string, init: RequestInit) {
  return fetch(new URL(path, API_URL), init);
}

export function forwardBody(request: Request): RequestInit & { duplex: 'half' } {
  return {
    body: request.body,
    duplex: 'half',
    headers: { 'content-type': request.headers.get('content-type') ?? '' },
  };
}
