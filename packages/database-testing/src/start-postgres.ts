import { PostgreSqlContainer } from '@testcontainers/postgresql';

type RunningPostgres = {
  connectionString: string;
  stop: () => Promise<void>;
};

export async function startPostgres(): Promise<RunningPostgres> {
  const container = await new PostgreSqlContainer('postgres:18')
    .withSharedMemorySize(256 * 1024 ** 2)
    .withCommand(['postgres', '-c', 'max_connections=300', '-c', 'fsync=off'])
    .start();
  return {
    connectionString: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
  };
}
