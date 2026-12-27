import { request } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

const { E2E_LEADS_API_PORT = '4338' } = process.env;
const baseURL = `http://127.0.0.1:${E2E_LEADS_API_PORT}`;

export type Answers = Record<string, { status?: number; body: unknown }>;

const requestsSchema = z.array(
  z.object({ place: z.string(), query: z.string(), body: z.unknown() }),
);

async function ask<Value>(work: (api: APIRequestContext) => Promise<Value>) {
  const api = await request.newContext({ baseURL });
  try {
    return await work(api);
  } finally {
    await api.dispose();
  }
}

export function startAnswers(answers: Answers) {
  return ask(async (api) => {
    await api.post('/test/start', { data: answers });
  });
}

export function changeAnswers(answers: Answers) {
  return ask(async (api) => {
    await api.post('/test/change', { data: answers });
  });
}

export function readRequests(place: string) {
  return ask(async (api) => {
    const response = await api.get('/test/requests');
    return requestsSchema.parse(await response.json()).filter((seen) => seen.place === place);
  });
}
