import { createDatabase, resumeServicePausedRuns } from '@swift-wing/database';
import { parseEnvironment } from '@swift-wing/shared';
import { connectLazily, createSignaler, signalRun } from '@swift-wing/workflows/client';
import type { Log } from '@swift-wing/workflows/client';
import { connectionSchema } from './environment.ts';

const settings = parseEnvironment(connectionSchema, process.env);
const log: Log = (level, message, details) => {
  console[level](message, details);
};
const { database, close: closeDatabase } = createDatabase(settings.DATABASE_URL, (error) => {
  log('error', 'A Postgres connection was lost', { reason: error.message });
});
const { client, close: closeTemporal } = connectLazily({
  address: settings.TEMPORAL_ADDRESS,
  namespace: settings.TEMPORAL_NAMESPACE,
});

try {
  const resumed = await resumeServicePausedRuns(database);
  const signalWithStart = createSignaler({ client, log });
  for (const run of resumed) {
    await signalRun(signalWithStart, run);
  }
  log('info', 'Resumed the runs that were paused because of us', { count: resumed.length });
} finally {
  await closeTemporal();
  await closeDatabase();
}
