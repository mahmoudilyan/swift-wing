import type { Database } from '@swift-wing/database';
import type { TregClient } from '@swift-wing/enrichment/treg';
import type { CheckSite, ReadCareers } from '@swift-wing/shared';
import type { SignalWithStart } from '../client/create-signaler.ts';
import type { Log } from '../client/log.ts';
import type { JobKind } from '../scheduled-jobs.ts';
import type { TaskQueue } from '../task-queues.ts';

export type DataSource =
  { mode: 'off' } | { mode: 'live' | 'sample'; treg: TregClient; tokenFingerprint: string };

export type AreaContext = {
  checkSite: CheckSite;
  database: Database;
  dataSource: DataSource;
  environment: NodeJS.ProcessEnv;
  log: Log;
  now: () => Date;
  readCareers: ReadCareers;
  signalDailyLimitMicros: number;
  signalWithStart: SignalWithStart;
};

export type Job = () => Promise<void>;

export type Activities = Record<string, (...input: never[]) => Promise<unknown>>;

export type AreaActivities = {
  activities?: Partial<Record<TaskQueue, Activities>>;
} & Partial<Record<JobKind, Record<string, Job>>>;

export type CreateAreaActivities = (context: AreaContext) => AreaActivities;
