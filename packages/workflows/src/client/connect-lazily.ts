import { Client, Connection } from '@temporalio/client';
import { createRetries } from './create-retries.ts';

export type TemporalSettings = { address: string; namespace: string };

export function connectLazily({ address, namespace }: TemporalSettings) {
  const retries = createRetries();
  const connection = Connection.lazy({
    address,
    channelArgs: { 'grpc.max_reconnect_backoff_ms': 5000 },
    interceptors: [retries.interceptor],
  });
  return {
    client: new Client({ connection, namespace }),
    close: async () => {
      await retries.stop();
      await connection.close();
    },
  };
}
