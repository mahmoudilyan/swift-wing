import { createDatabase, migrateDatabase } from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { workspaceSummarySchema } from '@swift-wing/shared';
import { afterAll, expect, test, vi } from 'vitest';
import { offlineTemporal } from '../../tests/offline-temporal.ts';
import { clerk, createToken } from '../../tests/session-tokens.ts';
import { buildServer } from '../build-server.ts';

const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
const findOrganizationName = vi.fn((organizationId: string) =>
  Promise.resolve(`Name of ${organizationId}`),
);
const server = buildServer({
  clerk,
  database,
  findOrganizationName,
  monthlyAllowanceMicros: 10_000_000,
  temporal: offlineTemporal,
});

afterAll(async () => {
  await server.close();
  await close();
});

function getWorkspace(token?: string) {
  return server.inject({
    method: 'GET',
    url: '/workspace',
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });
}

test('creates the workspace on first use and describes it', async () => {
  const response = await getWorkspace(createToken({ organizationId: 'org_first' }));
  const { id, credits, ...rest } = workspaceSummarySchema.parse(response.json());

  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(id).not.toBe('');
  expect(credits).toMatchObject({ monthly: 10_000, total: 10_000, left: 10_000, used: 0 });
  expect(rest).toEqual({
    name: 'Name of org_first',
    plan: null,
    isAdmin: true,
    hasActiveRun: false,
    canBuyCredits: false,
    buyingBlock: 'not_set_up',
    accountProblem: null,
  });
});

test('says whether the person is an admin', async () => {
  const token = createToken({ organizationId: 'org_first', role: 'member' });

  expect((await getWorkspace(token)).json()).toMatchObject({ isAdmin: false });
});

test('keeps organizations apart and reads each name once', async () => {
  findOrganizationName.mockClear();
  const ask = async (organizationId: string) =>
    workspaceSummarySchema.parse((await getWorkspace(createToken({ organizationId }))).json());
  const left = await ask('org_left');
  const right = await ask('org_right');

  expect(right.id).not.toBe(left.id);
  expect([left.name, right.name]).toEqual(['Name of org_left', 'Name of org_right']);
  await expect(ask('org_left')).resolves.toEqual(left);
  expect(findOrganizationName.mock.calls).toEqual([['org_left'], ['org_right']]);
});

test('fails without storing a wrong name when Clerk does not answer', async () => {
  const token = createToken({ organizationId: 'org_late' });
  findOrganizationName.mockRejectedValueOnce(new Error('Clerk is down'));

  expect((await getWorkspace(token)).statusCode).toBe(500);
  expect((await getWorkspace(token)).json()).toMatchObject({ name: 'Name of org_late' });
});

test('needs a session and an organization', async () => {
  const signedOut = await getWorkspace();
  const withoutOrganization = await getWorkspace(createToken());

  expect(signedOut.statusCode).toBe(401);
  expect(signedOut.json()).toEqual({ error: 'Unauthenticated' });
  expect(withoutOrganization.statusCode).toBe(403);
  expect(withoutOrganization.json()).toEqual({ error: 'Choose an organization first.' });
});
