import { Client, Connection } from '@temporalio/client';

export type TemporalSettings = { address: string; namespace: string };

export function connectLazily({ address, namespace }: TemporalSettings) {
  const connection = Connection.lazy({
    address,
    channelArgs: { 'grpc.max_reconnect_backoff_ms': 5000 },
  });
  return { client: new Client({ connection, namespace }), close: () => connection.close() };
}
