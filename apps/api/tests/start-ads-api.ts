import { randomBytes } from 'node:crypto';
import { createConnectionAccess, readConnectionSettings } from '@swift-wing/connections';
import { startFakePlatforms } from '@swift-wing/connections/testing';
import { claimDataSource, createDatabase, migrateDatabase } from '@swift-wing/database';
import { startPostgres } from '@swift-wing/database-testing';
import { parseEnvironment, platformSchema } from '@swift-wing/shared';
import { z } from 'zod';
import { buildServer } from '../src/build-server.ts';
import { environmentSchema } from '../src/environment.ts';
import { adsScenarioSchema, createAdsScenarios } from './ads-scenarios.ts';
import { offlineTemporal } from './offline-temporal.ts';

const { connectionString, stop } = await startPostgres();
const { APP_URL, CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, HOST, PORT } = parseEnvironment(
  environmentSchema.extend({ APP_URL: z.url() }),
  { ...process.env, DATABASE_URL: connectionString },
);
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
await claimDataSource(database, { mode: 'live', at: new Date() });

const fake = await startFakePlatforms();
const connections = readConnectionSettings({
  ...fake.environment,
  APP_URL,
  CONNECTION_KEY: randomBytes(32).toString('base64'),
});
const access = createConnectionAccess({
  database,
  settings: connections,
  log: (level, message, details) => {
    console.warn(level, message, details);
  },
  now: () => new Date(),
});
const known = { organizationId: '' };
const server = buildServer({
  clerk: { publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: CLERK_SECRET_KEY },
  connections,
  database,
  findOrganizationName: (organizationId) => {
    known.organizationId = organizationId;
    return Promise.resolve('Kestrel Robotics');
  },
  findUserName: () => Promise.resolve('Ines Falk'),
  logger: { level: 'error' },
  isWorkerRunning: () => Promise.resolve(true),
  monthlyAllowanceMicros: null,
  temporal: offlineTemporal,
});
const scenarios = createAdsScenarios({ access, database });

const usualAccounts = [
  { id: '508211946', name: 'Kestrel Robotics EMEA', currency: 'EUR', state: 'open' },
  { id: '508377102', name: 'Kestrel Robotics North America', currency: 'USD', state: 'open' },
] as const;
const usualMetaAccount = {
  id: '20411873',
  name: 'Kestrel Robotics',
  currency: 'EUR',
  state: 'open',
} as const;
const accountSchema = z.object({
  id: z.string(),
  name: z.string(),
  currency: z.string(),
  state: z.enum(['open', 'view_only', 'terms_not_accepted']),
});
const signInSchema = z.object({
  platform: platformSchema,
  outcome: z.enum(['approved', 'cancelled']).default('approved'),
  withheldScopes: z.array(z.string()).default([]),
  linkedinAccounts: z.array(accountSchema).default([...usualAccounts]),
  metaAccounts: z.array(accountSchema).default([usualMetaAccount]),
});

server.post('/test/scenario', (request) =>
  scenarios.prepare(known.organizationId, adsScenarioSchema.parse(request.body)),
);

server.post('/test/sign-in', async (request, reply) => {
  const { linkedinAccounts, metaAccounts, platform, ...change } = signInSchema.parse(request.body);
  fake.changeSignIn(platform, change);
  fake.setAccounts('linkedin', linkedinAccounts);
  fake.setAccounts('meta', metaAccounts);
  return reply.code(204).send();
});

server.addHook('onClose', async () => {
  await close();
  await fake.stop();
  await stop();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
