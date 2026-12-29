import { readDataSource } from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import {
  connectLazily,
  createSignaler,
  createTemporalPing,
  createWorkerCheck,
} from '@swift-wing/workflows/client';
import type { Log, SignalWithStart, TemporalSettings } from '@swift-wing/workflows/client';

export type BackgroundWork = {
  isEnrichmentAvailable: () => Promise<boolean>;
  signalWithStart: SignalWithStart;
};

type TemporalOptions = {
  database: Database;
  isWorkerRunning?: (() => Promise<boolean>) | undefined;
  log: Log;
};

export function connectToTemporal(
  settings: TemporalSettings,
  { database, isWorkerRunning, log }: TemporalOptions,
): BackgroundWork & { close: () => Promise<void>; pingTemporal: () => Promise<void> } {
  const { client, close } = connectLazily(settings);
  const isPolled = isWorkerRunning ?? createWorkerCheck({ client, taskQueue: 'enrichment' });
  return {
    close,
    isEnrichmentAvailable: async () => {
      const dataSource = await readDataSource(database);
      return dataSource !== null && dataSource.mode !== 'off' && (await isPolled());
    },
    pingTemporal: createTemporalPing(client),
    signalWithStart: createSignaler({ client, log }),
  };
}
