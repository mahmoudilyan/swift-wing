import { getAuth } from '@clerk/react-router/server';
import { errorSchema, parseEnvironment } from '@swift-wing/shared';
import { data, redirect } from 'react-router';
import type { LoaderFunctionArgs } from 'react-router';
import { z } from 'zod';

const { API_URL } = parseEnvironment(
  z.object({ API_URL: z.url().default('http://127.0.0.1:3001') }),
  process.env,
);

type ApiRequest<Schema extends z.ZodType> = {
  path: string;
  schema: Schema;
  init?: RequestInit;
};

type ApiAnswer<Value> = { value: Value; error?: never } | { value?: never; error: string };

export async function requireToken(args: LoaderFunctionArgs) {
  const { getToken } = await getAuth(args);
  const token = await getToken();
  if (token === null) {
    const { pathname, search } = new URL(args.request.url);
    const page = args.request.method === 'GET' ? `${pathname}${search}` : '/tables/new';
    throw redirect(`/sign-in?${new URLSearchParams({ redirect_url: page }).toString()}`);
  }
  return token;
}

async function send(token: string, path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token}`);
  return fetch(new URL(path, API_URL), { ...init, headers });
}

export async function loadFromApi<Schema extends z.ZodType>(
  args: LoaderFunctionArgs,
  { path, schema }: ApiRequest<Schema>,
) {
  const response = await send(await requireToken(args), path, { signal: args.request.signal });
  const body: unknown = await response.json();
  if (!response.ok) {
    throw data(errorSchema.parse(body), {
      status: response.status,
      statusText: response.statusText,
    });
  }
  return schema.parse(body);
}

export async function submitToApi<Schema extends z.ZodType>(
  args: LoaderFunctionArgs,
  { path, schema, init }: ApiRequest<Schema>,
): Promise<ApiAnswer<z.output<Schema>>> {
  const token = await requireToken(args);
  try {
    const response = await send(token, path, { ...init, method: 'POST' });
    const body: unknown = await response.json();
    return response.ok ? { value: schema.parse(body) } : { error: errorSchema.parse(body).error };
  } catch (error) {
    console.error(error);
    return { error: 'We could not reach our server. Try again.' };
  }
}

export function forwardBody(request: Request): RequestInit & { duplex: 'half' } {
  return {
    body: request.body,
    duplex: 'half',
    headers: { 'content-type': request.headers.get('content-type') ?? '' },
  };
}
