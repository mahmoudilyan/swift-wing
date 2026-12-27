import { claimDataSource, createDatabase, migrateDatabase } from '@swift-wing/database';
import { startPostgres } from '@swift-wing/database-testing';
import { parseEnvironment } from '@swift-wing/shared';
import { buildServer } from '../src/build-server.ts';
import { createOrganizationNames } from '../src/create-organization-names.ts';
import { environmentSchema } from '../src/environment.ts';
import { offlineTemporal } from './offline-temporal.ts';

const { connectionString, stop } = await startPostgres();
const { CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, DEFAULT_MONTHLY_ALLOWANCE_MICROS, HOST, PORT } =
  parseEnvironment(environmentSchema, { ...process.env, DATABASE_URL: connectionString });
const clerk = { publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: CLERK_SECRET_KEY };
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
await claimDataSource(database, { mode: 'sample', at: new Date() });
const server = buildServer({
  clerk,
  database,
  findOrganizationName: createOrganizationNames(clerk),
  monthlyAllowanceMicros: DEFAULT_MONTHLY_ALLOWANCE_MICROS ?? null,
  temporal: offlineTemporal,
});

server.addHook('onClose', async () => {
  await close();
  await stop();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
