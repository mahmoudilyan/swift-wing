import type { Client } from '@temporalio/client';

const limitMs = 2000;

export function createTemporalPing(client: Client): () => Promise<void> {
  return async () => {
    await client.withDeadline(Date.now() + limitMs, () =>
      client.workflowService.describeNamespace({ namespace: client.options.namespace }),
    );
  };
}
