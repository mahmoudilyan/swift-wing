import { expect, test, vi } from 'vitest';
import { createDataSource } from './create-data-source.ts';

const log = vi.fn();
const lookup = {
  endpointId: 'crawl4ai.people.email.find',
  output: 'work_email',
  inputs: { name: 'Ada Example', domain: 'acme.example' },
  workspaceId: 'workspace',
  lookupId: 'lookup',
  maximumMicros: 990,
} as const;

test('has no client while lookups are off', () => {
  expect(createDataSource({ mode: 'off' }, { log })).toEqual({ mode: 'off' });
});

test('sample data never leaves the machine', async () => {
  const fetch = vi.fn(() => Promise.reject(new Error('A request left the machine')));
  vi.stubGlobal('fetch', fetch);
  const source = createDataSource({ mode: 'sample' }, { log });
  vi.unstubAllGlobals();
  if (source.mode === 'off') {
    throw new Error('Sample data has a client');
  }

  const outcomes = [
    await source.treg.lookUp(lookup),
    await source.treg.countPeople({
      workspaceId: 'workspace',
      filters: { countries: ['Germany'] },
    }),
  ];

  for (const { kind } of outcomes) {
    expect(['found', 'not_found']).toContain(kind);
  }
  expect(fetch).not.toHaveBeenCalled();
});

test('live lookups go to the configured address with the token, which is never logged', async () => {
  const requests: Request[] = [];
  const source = createDataSource(
    { mode: 'live', token: 'private-token', url: 'https://treg.example', organizationId: null },
    {
      log,
      fetch: (request) => {
        requests.push(request);
        return Promise.resolve(Response.json({}, { status: 401 }));
      },
    },
  );
  if (source.mode === 'off') {
    throw new Error('Live data has a client');
  }

  expect(await source.treg.lookUp(lookup)).toMatchObject({
    kind: 'account_problem',
    reason: 'token_rejected',
  });

  expect(requests.map(({ url }) => new URL(url).host)).toEqual(['treg.example']);
  expect(requests[0]?.headers.get('X-Treg-Token')).toBe('private-token');
  expect(source.tokenFingerprint).toMatch(/^[0-9a-f]{16}$/);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-token|Ada|acme/);
});
