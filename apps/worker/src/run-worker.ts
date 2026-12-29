import {
  claimDataSource,
  createDatabase,
  describeFailure,
  hideRowValues,
  pingDatabase,
  reportDataSourceProblem,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';
import { dataKindRefusals } from '@swift-wing/enrichment';
import type { DataSourceMode } from '@swift-wing/enrichment';
import { createReadiness } from '@swift-wing/shared';
import { collectActivities } from '@swift-wing/workflows';
import type { CreateAreaActivities, DataSource } from '@swift-wing/workflows';
import { createSignaler, createTemporalPing, ensureSchedules } from '@swift-wing/workflows/client';
import type { Log } from '@swift-wing/workflows/client';
import { Client } from '@temporalio/client';
import { NativeConnection } from '@temporalio/worker';
import type { Worker } from '@temporalio/worker';
import { createCheckSite } from './create-check-site.ts';
import { createDataSource } from './create-data-source.ts';
import { createReadCareers } from './create-read-careers.ts';
import { createWorkers, runWorkers } from './create-workers.ts';
import type { readSettings } from './environment.ts';
import { startHealthServer } from './start-health-server.ts';
import { watchAccount } from './watch-account.ts';
import type { ReportProblem } from './watch-account.ts';

type RunWorkerOptions = {
  areas: readonly CreateAreaActivities[];
  environment: NodeJS.ProcessEnv;
  log: Log;
  settings: ReturnType<typeof readSettings>;
};

async function claimDatabase(database: Database, mode: DataSourceMode) {
  const claim = await claimDataSource(database, { mode, at: new Date() });
  if (claim !== 'claimed') {
    throw new Error(dataKindRefusals[claim]);
  }
}

function createProblemReport(database: Database, log: Log): ReportProblem {
  return async (problem) => {
    if (problem !== null) {
      log('error', 'The data source refuses this server', { problem });
    }
    try {
      await reportDataSourceProblem(database, { problem, at: new Date() });
      return true;
    } catch (error) {
      log('error', 'The state of the data source was not saved', { reason: hideRowValues(error) });
      return false;
    }
  };
}

function watchDataSource(dataSource: DataSource, reportProblem: ReportProblem): DataSource {
  return dataSource.mode === 'off'
    ? dataSource
    : { ...dataSource, treg: watchAccount(dataSource.treg, reportProblem) };
}

function areTakingWork(workers: readonly Worker[]) {
  const stopped = workers.filter((worker) => worker.getState() !== 'RUNNING');
  return stopped.length === 0
    ? Promise.resolve()
    : Promise.reject(new Error(`${stopped.length} of ${workers.length} queues take no work`));
}

async function answerHealthChecks({
  client,
  database,
  log,
  port,
  workers,
}: {
  client: Client;
  database: Database;
  log: Log;
  port: number | undefined;
  workers: readonly Worker[];
}) {
  if (port === undefined) {
    return undefined;
  }
  const isReady = createReadiness({
    checks: {
      postgres: () => pingDatabase(database),
      temporal: createTemporalPing(client),
      queues: () => areTakingWork(workers),
    },
    report: (check, error) => {
      log('error', 'This worker is not ready', { check, reason: describeFailure(error) });
    },
  });
  return startHealthServer({ isReady, port });
}

async function runOnTemporal(
  database: Database,
  { areas, environment, log, settings }: RunWorkerOptions,
) {
  const { address, namespace } = settings.temporal;
  const connection = await NativeConnection.connect({ address });
  try {
    const client = new Client({ connection, namespace });
    const activities = collectActivities(areas, {
      checkSite: createCheckSite(settings.dataSource.mode, { database, environment }),
      database,
      dataSource: watchDataSource(
        createDataSource(settings.dataSource, { log }),
        createProblemReport(database, log),
      ),
      environment,
      log,
      now: () => new Date(),
      readCareers: createReadCareers(settings.dataSource.mode, { database, environment }),
      signalDailyLimitMicros: settings.signalDailyLimitMicros,
      signalWithStart: createSignaler({ client, log }),
    });
    const { mode } = settings.dataSource;
    const workers = await createWorkers({ activities, connection, mode, namespace });
    await ensureSchedules(client);
    log('info', 'The worker takes work', {
      mode,
      taskQueues: workers.map(({ options }) => options.taskQueue),
    });
    const port = settings.healthPort;
    const health = await answerHealthChecks({ client, database, log, port, workers });
    try {
      await runWorkers(workers);
    } finally {
      health?.close();
    }
  } finally {
    await connection.close();
  }
}

export async function runWorker(options: RunWorkerOptions) {
  const { log, settings } = options;
  const { database, close } = createDatabase(settings.databaseUrl, (error) => {
    log('error', 'A Postgres connection was lost', { reason: error.message });
  });
  try {
    await claimDatabase(database, settings.dataSource.mode);
    await runOnTemporal(database, options);
  } finally {
    await close();
  }
}
