import { createDatabase, migrateDatabase } from '@swift-wing/database';
import { startPostgres } from '@swift-wing/database-testing';
import { parseEnvironment } from '@swift-wing/shared';
import { buildServer } from '../src/build-server.ts';
import { environmentSchema } from '../src/environment.ts';

const { connectionString, stop } = await startPostgres();
const { CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, HOST, PORT } = parseEnvironment(
  environmentSchema,
  { ...process.env, DATABASE_URL: connectionString },
);
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
const server = buildServer({
  clerk: { publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: CLERK_SECRET_KEY },
  database,
  monthlyAllowanceMicros: null,
});

server.addHook('onClose', async () => {
  await close();
  await stop();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
