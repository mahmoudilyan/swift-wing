import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { TestWorkflowEnvironment } from '@temporalio/testing';

const workerFile = fileURLToPath(new URL('../../worker/src/main.ts', import.meta.url));
const readyMessage = 'The worker takes work';

function startWorker(settings: NodeJS.ProcessEnv) {
  const worker = spawn(process.execPath, [workerFile], {
    env: { PATH: process.env['PATH'], TREG_MODE: 'sample', ...settings },
  });
  const isReady = Promise.withResolvers<undefined>();
  const seen: string[] = [];
  for (const stream of [worker.stdout, worker.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk: string) => {
      seen.push(chunk);
      if (seen.join('').includes(readyMessage)) {
        isReady.resolve(undefined);
      }
    });
  }
  const exit = once(worker, 'exit');
  void exit.then(() => {
    isReady.reject(new Error(`The worker stopped:\n${seen.join('')}`));
  });
  return {
    ready: isReady.promise,
    stop: async () => {
      worker.kill('SIGTERM');
      await exit;
    },
  };
}

export async function startTemporalWorker(databaseUrl: string) {
  const temporal = await TestWorkflowEnvironment.createLocal();
  const { address, namespace = 'default' } = temporal;
  const worker = startWorker({
    DATABASE_URL: databaseUrl,
    TEMPORAL_ADDRESS: address,
    TEMPORAL_NAMESPACE: namespace,
  });
  await worker.ready;
  return {
    settings: { address, namespace },
    runMaintenance: () => temporal.client.schedule.getHandle('swift-wing-maintenance').trigger(),
    stop: async () => {
      await worker.stop();
      await temporal.teardown();
    },
  };
}
