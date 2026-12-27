import { parseEnvironment } from '@swift-wing/shared';
import { NativeConnection } from '@temporalio/worker';
import { createWorker } from './create-worker.ts';
import { environmentSchema } from './environment.ts';

const { TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE } = parseEnvironment(environmentSchema, process.env);
const connection = await NativeConnection.connect({ address: TEMPORAL_ADDRESS });

try {
  const worker = await createWorker({
    connection,
    namespace: TEMPORAL_NAMESPACE,
    providers: new Map(),
  });
  await worker.run();
} finally {
  await connection.close();
}
