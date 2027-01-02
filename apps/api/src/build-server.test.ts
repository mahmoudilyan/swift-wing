import { createDatabase } from '@swift-wing/database';
import { afterAll, expect, test } from 'vitest';
import { offlineTemporal } from '../tests/offline-temporal.ts';
import { clerk, createToken, unknownPrivateKey } from '../tests/session-tokens.ts';
import { buildServer } from './build-server.ts';

const { database, close } = createDatabase('postgres://127.0.0.1:1/unused', console.error);
const logLines: string[] = [];
const server = buildServer({
  clerk,
  database,
  findOrganizationName: (organizationId) => Promise.resolve(organizationId),
  logger: { stream: { write: (line) => logLines.push(line) } },
  monthlyAllowanceMicros: null,
  temporal: offlineTemporal,
});

afterAll(async () => {
  await server.close();
  await close();
});

function getCurrentUser(token?: string) {
  return server.inject({
    method: 'GET',
    url: '/me',
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });
}

test('reports that it is healthy without a session', async () => {
  const response = await server.inject({ method: 'GET', url: '/health' });

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
});

test('stays alive but is not ready while Postgres and Temporal are away, without saying why', async () => {
  const ready = await server.inject({ method: 'GET', url: '/ready' });
  const alive = await server.inject({ method: 'GET', url: '/health' });

  expect(ready.statusCode).toBe(503);
  expect(ready.json()).toEqual({ status: 'unavailable' });
  expect(alive.statusCode).toBe(200);
  expect(logLines.join('')).toContain('"check":"postgres"');
  expect(logLines.join('')).toContain('"check":"temporal"');
});

test('identifies the user of a valid session', async () => {
  const response = await getCurrentUser(createToken());

  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ userId: 'user_example' });
});

test.each([
  ['is missing', undefined],
  ['is malformed', 'not-a-token'],
  ['has expired', createToken({ lifetime: -60 })],
  ['ended 20 seconds ago', createToken({ lifetime: -20 })],
  ['has an unknown signature', createToken({ key: unknownPrivateKey })],
])('rejects a session that %s', async (_reason, token) => {
  const response = await getCurrentUser(token);

  expect(response.statusCode).toBe(401);
  expect(response.json()).toEqual({ error: 'Unauthenticated' });
});

test('takes a session that ended while the web server was still asking', async () => {
  const response = await getCurrentUser(createToken({ lifetime: -12 }));

  expect(response.statusCode).toBe(200);
});

test('logs an unexpected failure without the query values, and hides it from the user', async () => {
  const response = await server.inject({
    method: 'GET',
    url: '/lists',
    headers: { authorization: `Bearer ${createToken({ organizationId: 'org_example' })}` },
  });

  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({ error: 'Something went wrong on our side. Try again.' });
  expect(logLines.join('')).toContain('ECONNREFUSED');
  expect(logLines.join('')).not.toContain('org_example');
});

test('never logs what people search for', async () => {
  await server.inject({ method: 'GET', url: '/lists?q=grace%40example.com' });

  const lines = logLines.filter((line) => line.includes('incoming request'));
  expect(lines.at(-1)).toContain('"url":"/lists"');
  expect(logLines.join('')).not.toContain('grace');
});

const missingId = '00000000-0000-4000-8000-000000000000';

test.each([
  ['GET', `/lists/${missingId}`],
  ['GET', `/lists/${missingId}/live`],
  ['POST', `/lists/${missingId}/export`],
  ['PATCH', `/lists/${missingId}/columns/${missingId}`],
  ['POST', `/lists/${missingId}/columns/${missingId}/runs`],
  ['GET', '/runs'],
  ['GET', '/connections'],
  ['POST', '/connections/linkedin/sign-ins'],
  ['POST', '/connections/sign-ins/complete'],
  ['GET', `/connections/sign-ins/${missingId}/accounts`],
  ['POST', `/connections/${missingId}/disconnect`],
  ['GET', '/audiences'],
  ['POST', '/audiences'],
  ['POST', '/audiences/estimate'],
  ['GET', `/audiences/${missingId}`],
  ['POST', `/audiences/${missingId}/syncs`],
  ['POST', `/audiences/${missingId}/delete`],
  ['POST', `/runs/${missingId}/pause`],
] as const)('asks for a session and a workspace on %s %s', async (method, url) => {
  const anonymous = await server.inject({ method, url });
  const withoutWorkspace = await server.inject({
    method,
    url,
    headers: { authorization: `Bearer ${createToken()}` },
  });

  expect(anonymous.statusCode).toBe(401);
  expect(withoutWorkspace.statusCode).toBe(403);
});
