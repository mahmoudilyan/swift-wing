import { readDataSource } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { connectLazily, createSignaler, createWorkerCheck } from '@swift-wing/workflows/client';
import type { Log, SignalWithStart, TemporalSettings } from '@swift-wing/workflows/client';

export type BackgroundWork = {
  isEnrichmentAvailable: () => Promise<boolean>;
  signalWithStart: SignalWithStart;
};

export function connectToTemporal(
  settings: TemporalSettings,
  { database, log }: { database: Database; log: Log },
): BackgroundWork & { close: () => Promise<void> } {
  const { client, close } = connectLazily(settings);
  const isPolled = createWorkerCheck({ client, taskQueue: 'enrichment' });
  return {
    close,
    isEnrichmentAvailable: async () => {
      const dataSource = await readDataSource(database);
      return dataSource !== null && dataSource.mode !== 'off' && (await isPolled());
    },
    signalWithStart: createSignaler({ client, log }),
  };
}
