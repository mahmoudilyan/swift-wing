import { fork } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { claimDataSource, createDatabase, migrateDatabase } from '@swift-wing/database';
import { startPostgres } from '@swift-wing/database-testing';
import { parseEnvironment } from '@swift-wing/shared';
import { ensureSchedules } from '@swift-wing/workflows/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { buildServer } from '../src/build-server.ts';
import { environmentSchema } from '../src/environment.ts';
import { createScenarioQueue } from './create-scenario-queue.ts';
import { listScenarioSchema, prepareLists } from './list-scenarios.ts';
import type { ListScenario } from './list-scenarios.ts';

const { connectionString, stop } = await startPostgres();
const { CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, HOST, PORT } = parseEnvironment(
  environmentSchema,
  { ...process.env, DATABASE_URL: connectionString },
);
await migrateDatabase(connectionString);
const { database, close } = createDatabase(connectionString, console.error);
await claimDataSource(database, { mode: 'sample', at: new Date() });

const temporal = await TestWorkflowEnvironment.createLocal();
await ensureSchedules(temporal.client);
await temporal.client.schedule.getHandle('swift-wing-maintenance').pause();
const worker = fork(fileURLToPath(new URL('../../worker/src/main.ts', import.meta.url)), [], {
  env: {
    PATH: process.env['PATH'],
    DATABASE_URL: connectionString,
    TEMPORAL_ADDRESS: temporal.address,
    TREG_MODE: 'sample',
    STORE_PACE_SECONDS: '0.5',
  },
  execArgv: [],
});

const known = { organizationId: '' };
const server = buildServer({
  clerk: { publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: CLERK_SECRET_KEY },
  database,
  findOrganizationName: (organizationId) => {
    known.organizationId = organizationId;
    return Promise.resolve('Kestrel Robotics');
  },
  monthlyAllowanceMicros: 10_000_000,
  storeSeconds: 0.5,
  temporal: { address: temporal.address, namespace: 'default' },
});

server.addHook('onError', (_request, _reply, error, done) => {
  console.error(error);
  done();
});

const showScenario = createScenarioQueue(({ name }: ListScenario) => {
  if (known.organizationId === '') {
    throw new Error('Open a page as a signed-in user first');
  }
  return prepareLists(database, { name, organizationId: known.organizationId });
});
server.post('/test/scenario', (request) => showScenario(listScenarioSchema.parse(request.body)));

server.addHook('onClose', async () => {
  if (worker.exitCode === null) {
    const isStopped = once(worker, 'exit');
    worker.kill('SIGTERM');
    await isStopped;
  }
  await temporal.teardown();
  await close();
  await stop();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => void server.close());
}

await server.listen({ host: HOST, port: PORT });
