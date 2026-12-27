import { fileURLToPath } from 'node:url';
import { createEnrichmentActivities, enrichmentTaskQueue } from '@swift-wing/workflows';
import type { EnrichmentProvider } from '@swift-wing/workflows';
import { Worker } from '@temporalio/worker';
import type { NativeConnection } from '@temporalio/worker';

type CreateWorkerOptions = {
  connection: NativeConnection;
  namespace: string;
  providers: ReadonlyMap<string, EnrichmentProvider>;
};

export function createWorker({ connection, namespace, providers }: CreateWorkerOptions) {
  return Worker.create({
    connection,
    namespace,
    taskQueue: enrichmentTaskQueue,
    workflowsPath: fileURLToPath(import.meta.resolve('@swift-wing/workflows/workflows')),
    activities: createEnrichmentActivities(providers),
  });
}
