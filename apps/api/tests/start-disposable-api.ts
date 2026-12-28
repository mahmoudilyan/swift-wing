import { createDatabase, migrateDatabase } from '@swift-wing/database';
import { startPostgres } from '@swift-wing/database-testing';
import { parseEnvironment } from '@swift-wing/shared';
import { z } from 'zod';
import { buildServer } from '../src/build-server.ts';
import { createOrganizationNames } from '../src/create-organization-names.ts';
import { environmentSchema } from '../src/environment.ts';
import { startTemporalWorker } from './start-worker.ts';

const { connectionString, stop } = await startPostgres();
const { CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, DEFAULT_MONTHLY_ALLOWANCE_MICROS, HOST, PORT } =
  parseEnvironment(environmentSchema, { ...process.env, DATABASE_URL: connectionString });
const clerk = { publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: CLERK_SECRET_KEY };
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
const worker = await startTemporalWorker(connectionString);
const server = buildServer({
  clerk,
  database,
  findOrganizationName: createOrganizationNames(clerk),
  monthlyAllowanceMicros: DEFAULT_MONTHLY_ALLOWANCE_MICROS ?? null,
  temporal: worker.settings,
});

const endedVisitSchema = z.object({ siteId: z.uuid() });

server.post('/test/end-visits', async (request, reply) => {
  const { siteId } = endedVisitSchema.parse(request.body);
  await database.execute(
    `update site_visitors set last_seen_at = last_seen_at - interval '6 minutes' where site_id = '${siteId}'`,
  );
  await worker.runMaintenance();
  return reply.code(204).send();
});

server.addHook('onClose', async () => {
  await worker.stop();
  await close();
  await stop();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
