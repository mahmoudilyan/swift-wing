import { expect, test } from 'vitest';
import { callEndpoint } from '../src/treg/call-endpoint.ts';
import type { CallReader } from '../src/treg/outcomes.ts';
import type { TregParameters } from '../src/treg/send-request.ts';
import { now } from './open-test-client.ts';

const reader: CallReader<unknown> = {
  isFree: true,
  missStatuses: [],
  throttleStatuses: [],
  read: (value) => ({ kind: 'found', value }),
};

async function send(request: TregParameters) {
  const requests: Request[] = [];
  const outcome = await callEndpoint(
    {
      url: 'https://treg.example',
      token: 'secret-token',
      now: () => now,
      fetch: (sent) => {
        requests.push(sent);
        return Promise.resolve(Response.json({ domains: [] }));
      },
      log: () => undefined,
    },
    { takeTurn: () => Promise.resolve(0) },
    {
      ...request,
      endpointId: 'example.domains.list',
      workspaceId: 'workspace-1',
      idempotencyKey: 'build-0-1',
      maximumMicros: 1000,
      timeoutMs: 1000,
      isBackground: true,
      reader,
    },
  );
  expect(outcome).toMatchObject({ kind: 'found', value: { domains: [] } });
  const [sent] = requests;
  return { url: sent?.url, headers: sent?.headers, body: await sent?.text() };
}

test('sends a list of tasks as the body of a POST call', async () => {
  const tasks = [{ search_terms: ['cdn.example'], limit: 100 }];
  const { body, headers, url } = await send({ method: 'POST', parameters: tasks });

  expect(url).toBe('https://treg.example/call/example.domains.list');
  expect(JSON.parse(body ?? '')).toEqual(tasks);
  expect(headers?.get('Content-Type')).toBe('application/json');
  expect(headers?.get('Idempotency-Key')).toBe('build-0-1');
  expect(headers?.get('X-Treg-Route-Max-Cost')).toBe('0.001000');
});

test('sends named values in the body of a POST call, and in the address of a GET call', async () => {
  const parameters = { domain: 'acme.example', limit: 2 };
  expect(await send({ method: 'POST', parameters })).toMatchObject({
    url: 'https://treg.example/call/example.domains.list',
    body: JSON.stringify(parameters),
  });
  expect(await send({ method: 'GET', parameters })).toMatchObject({
    url: 'https://treg.example/call/example.domains.list?domain=acme.example&limit=2',
    body: '',
  });
});
