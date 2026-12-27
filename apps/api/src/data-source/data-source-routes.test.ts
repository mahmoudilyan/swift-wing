import {
  claimDataSource,
  createDatabase,
  migrateDatabase,
  reportDataSourceProblem,
} from '@swift-wing/database';
import { createEmptyDatabase } from '@swift-wing/database-testing';
import { afterAll, expect, test } from 'vitest';
import { offlineTemporal } from '../../tests/offline-temporal.ts';
import { clerk, createToken } from '../../tests/session-tokens.ts';
import { buildServer } from '../build-server.ts';

const connectionString = await createEmptyDatabase(process.env['TEST_DATABASE_SERVER_URL'] ?? '');
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
const server = buildServer({
  clerk,
  database,
  findOrganizationName: (organizationId) => Promise.resolve(organizationId),
  monthlyAllowanceMicros: null,
  temporal: offlineTemporal,
});
const at = new Date('2026-12-15T12:00:00Z');

afterAll(async () => {
  await server.close();
  await close();
});

function getDataSource(token?: string) {
  return server.inject({
    method: 'GET',
    url: '/data-source',
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
  });
}

test('needs a session, but no organization', async () => {
  expect((await getDataSource()).statusCode).toBe(401);
  expect((await getDataSource(createToken())).statusCode).toBe(200);
});

test('keeps the sample label after lookups are turned off, and never tells the problem', async () => {
  const read = async () => (await getDataSource(createToken())).json<unknown>();
  expect(await read()).toEqual({ mode: 'off', isSample: false });

  await claimDataSource(database, { mode: 'sample', at });
  await reportDataSourceProblem(database, { problem: 'balance_empty', at });
  expect(await read()).toEqual({ mode: 'sample', isSample: true });

  await claimDataSource(database, { mode: 'off', at });
  expect(await read()).toEqual({ mode: 'off', isSample: true });
});
