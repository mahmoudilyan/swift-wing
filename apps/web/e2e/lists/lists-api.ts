import { request } from '@playwright/test';
import { z } from 'zod';

const { E2E_LISTS_API_PORT = '4338' } = process.env;

const filledSchema = z.object({
  clinics: z.uuid(),
  food: z.uuid(),
  freight: z.uuid(),
  operations: z.uuid(),
  tradeShow: z.uuid(),
});

async function prepare(name: 'empty' | 'filled' | 'off', isReadOnly = false) {
  const api = await request.newContext({ baseURL: `http://127.0.0.1:${E2E_LISTS_API_PORT}` });
  try {
    const response = await api.post('/test/scenario', { data: { name, isReadOnly } });
    if (!response.ok()) {
      throw new Error(`The API answered ${response.status()}: ${await response.text()}`);
    }
    const answer: unknown = await response.json();
    return answer;
  } finally {
    await api.dispose();
  }
}

export async function fillLists() {
  return filledSchema.parse(await prepare('filled'));
}

export async function shareFilledLists() {
  return filledSchema.parse(await prepare('filled', true));
}

export async function clearLists() {
  await prepare('empty');
}

export async function turnSearchOff() {
  await prepare('off');
}
