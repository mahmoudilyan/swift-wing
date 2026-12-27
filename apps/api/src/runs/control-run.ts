import { changeRunStatus, findRunSummary, raiseRunLimit, readRun } from '@swift-wing/database';
import type { Database, RunReference, RunStatus } from '@swift-wing/database';
import { formatCredits } from '@swift-wing/shared';
import type { RunRecord } from '@swift-wing/shared';
import { HttpError } from '../http-error.ts';

export const noRun = 'This run does not exist.';
const readsPerRequest = 2;

type RunAction = {
  to: Exclude<RunStatus, 'paused'>;
  from: readonly RunStatus[];
  reached: readonly RunStatus[];
};

export const runActions = {
  pause: {
    to: 'stopping',
    from: ['running'],
    reached: ['stopping', 'stopped', 'paused', 'ending', 'ended', 'finished'],
  },
  resume: { to: 'starting', from: ['stopped'], reached: ['starting', 'running', 'finished'] },
  end: {
    to: 'ending',
    from: ['starting', 'running', 'stopping', 'stopped', 'paused'],
    reached: ['ending', 'ended', 'finished'],
  },
} as const satisfies Record<string, RunAction>;

export function refuseChangedRun(): never {
  throw new HttpError(409, 'The run changed a moment ago. Try again.', { code: 'run_changed' });
}

export async function requireRun(database: Database, run: RunReference): Promise<RunRecord> {
  const summary = await findRunSummary(database, run);
  if (summary === undefined) {
    throw new HttpError(404, noRun);
  }
  return summary;
}

export async function applyRunAction(
  database: Database,
  reference: RunReference,
  { from, reached, to }: RunAction,
): Promise<void> {
  for (let read = 0; read < readsPerRequest; read += 1) {
    const run = await readRun(database, reference);
    if (run !== undefined && reached.includes(run.status)) {
      return;
    }
    if (run === undefined || !from.includes(run.status)) {
      return refuseChangedRun();
    }
    const { revision, status } = run;
    if (await changeRunStatus(database, { ...reference, revision, from: status, to })) {
      return;
    }
  }
  refuseChangedRun();
}

function hasThisLimit({ limitMicros, status }: RunRecord, wantedMicros: number) {
  return ['starting', 'running'].includes(status) && limitMicros === wantedMicros;
}

export async function raiseLimit(
  database: Database,
  reference: RunReference,
  spendingLimitMicros: number,
): Promise<void> {
  for (let read = 0; read < readsPerRequest; read += 1) {
    const run = await requireRun(database, reference);
    if (hasThisLimit(run, spendingLimitMicros)) {
      return;
    }
    const { limitMicros, revision, spentMicros } = run;
    const result = await raiseRunLimit(database, { ...reference, revision, spendingLimitMicros });
    if (result === 'raised') {
      return;
    }
    if (result === 'too_low') {
      const least = Math.max(limitMicros ?? 0, spentMicros);
      throw new HttpError(400, `Enter more than ${formatCredits(least)}.`, {
        code: 'limit_too_low',
      });
    }
  }
  refuseChangedRun();
}
