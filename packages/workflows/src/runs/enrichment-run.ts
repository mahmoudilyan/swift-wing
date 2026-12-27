import type { RunStatus, RunStatusChange, TakenRows } from '@swift-wing/database';
import {
  condition,
  continueAsNew,
  defineSignal,
  setHandler,
  workflowInfo,
} from '@temporalio/workflow';
import { lookupActivities, optionalActivities, recordActivities } from './proxied-activities.ts';
import { runRow } from './run-row.ts';
import type { RowControl } from './run-row.ts';
import type { BlockReason, RunInput } from './run-steps.ts';

type Step = 'again' | 'wait' | 'restart' | 'finished';
type Taken<Kind extends TakenRows['kind']> = Extract<TakenRows, { kind: Kind }>;
type Engine = {
  run: RunInput;
  open: Map<string, Promise<void>>;
  state: {
    changed: boolean;
    status: RunStatus;
    revision: number;
    closedRows: number;
    isRestarting: boolean;
    blockedBy: BlockReason | null;
    failure: { error: unknown } | null;
  };
  control: RowControl;
};

export const runChanged = defineSignal('runChanged');

const maximumOpenRows = 25;
const refillBelow = 21;
const { beginRun, changeRunStatus, closeOpenLookups, readRun, takeRows } = recordActivities;
const { finishOpenLookups } = lookupActivities;
const { recoverLookups } = optionalActivities;

function createEngine({ runId, workspaceId }: RunInput): Engine {
  const state: Engine['state'] = {
    changed: true,
    status: 'starting',
    revision: 0,
    closedRows: 0,
    isRestarting: false,
    blockedBy: null,
    failure: null,
  };
  return {
    run: { workspaceId, runId },
    open: new Map(),
    state,
    control: {
      canGoOn: () => state.status === 'running' && !state.isRestarting && state.blockedBy === null,
      block: (reason) => {
        state.blockedBy ??= reason;
      },
      reread: () => {
        state.changed = true;
      },
    },
  };
}

async function reread({ run, state }: Engine) {
  state.changed = false;
  const found = await readRun(run);
  state.status = found?.status ?? 'ended';
  state.revision = found?.revision ?? 0;
}

function openRows({ control, open, run, state }: Engine, { positions, rows }: Taken<'rows'>) {
  for (const row of rows) {
    const work = runRow(run, row, { control, positions })
      .catch((error: unknown) => {
        state.failure ??= { error };
      })
      .finally(() => {
        open.delete(row.rowId);
        state.closedRows += 1;
      });
    open.set(row.rowId, work);
  }
}

async function tryToFinishLookups({ run }: Engine) {
  try {
    await finishOpenLookups(run);
  } catch {
    return;
  }
}

async function tryToRecoverLookups({ run }: Engine) {
  try {
    await recoverLookups(run);
  } catch {
    return;
  }
}

async function change({ run, state }: Engine, to: RunStatusChange): Promise<Step> {
  await changeRunStatus({ ...run, ...to });
  state.changed = true;
  return 'again';
}

async function closeRun(
  engine: Engine,
  {
    from,
    revision,
    to,
  }: { from: RunStatus; revision: number; to: 'stopped' | 'ended' | 'finished' },
): Promise<Step> {
  await tryToFinishLookups(engine);
  await closeOpenLookups(engine.run);
  if (to === 'finished') {
    await tryToRecoverLookups(engine);
  }
  return change(engine, { ...engine.run, revision, from, to });
}

function pauseRun(engine: Engine, pauseReason: Taken<'blocked'>['reason'], revision: number) {
  engine.state.blockedBy = null;
  return change(engine, { ...engine.run, revision, from: 'running', to: 'paused', pauseReason });
}

async function takeMore(engine: Engine): Promise<Step> {
  const { open, run, state } = engine;
  const taken = await takeRows({
    ...run,
    openRowIds: [...open.keys()],
    limit: maximumOpenRows - open.size,
  });
  switch (taken.kind) {
    case 'rows':
      openRows(engine, taken);
      return 'again';
    case 'wait':
      return 'wait';
    case 'not_running':
      state.changed = true;
      return 'again';
    case 'blocked':
      return pauseRun(engine, taken.reason, taken.revision);
    case 'done':
      return open.size > 0
        ? 'wait'
        : closeRun(engine, { from: 'running', to: 'finished', revision: taken.revision });
  }
}

async function feedRun(engine: Engine): Promise<Step> {
  const { open, state } = engine;
  state.isRestarting ||= workflowInfo().continueAsNewSuggested;
  if (state.isRestarting || state.blockedBy !== null) {
    if (open.size > 0) {
      return 'wait';
    }
    return state.blockedBy === null ? 'restart' : pauseRun(engine, state.blockedBy, state.revision);
  }
  return open.size < refillBelow ? takeMore(engine) : 'wait';
}

async function startRun({ run, state }: Engine): Promise<Step> {
  state.blockedBy = null;
  await beginRun(run);
  state.changed = true;
  return 'again';
}

async function restRun(engine: Engine): Promise<Step> {
  await tryToFinishLookups(engine);
  return 'finished';
}

async function advance(engine: Engine): Promise<Step> {
  const { open, state } = engine;
  if (state.changed) {
    await reread(engine);
  }
  const { revision, status } = state;
  if (status === 'running') {
    return feedRun(engine);
  }
  if (open.size > 0) {
    return 'wait';
  }
  switch (status) {
    case 'starting':
      return startRun(engine);
    case 'stopping':
      return closeRun(engine, { from: status, to: 'stopped', revision });
    case 'ending':
      return closeRun(engine, { from: status, to: 'ended', revision });
    default:
      return restRun(engine);
  }
}

export async function enrichmentRun(input: RunInput): Promise<void> {
  const engine = createEngine(input);
  const { run, state } = engine;
  setHandler(runChanged, () => {
    state.changed = true;
  });
  for (;;) {
    const closedBefore = state.closedRows;
    const step = await advance(engine);
    if (state.failure !== null) {
      throw state.failure.error;
    }
    if (step === 'finished' && !state.changed) {
      return;
    }
    if (step === 'restart') {
      await continueAsNew<typeof enrichmentRun>(run);
    }
    if (step === 'wait') {
      await condition(() => state.changed || state.closedRows > closedBefore);
    }
  }
}
