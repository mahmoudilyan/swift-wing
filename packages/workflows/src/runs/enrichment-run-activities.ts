import { beginRun, changeRunStatus, readRun, requeueRow, takeRows } from '@swift-wing/database';
import type { RunStatusChange, TakenRows } from '@swift-wing/database';
import type { LookupContext } from './lookup-context.ts';
import { closeStep, lookUpStep } from './lookup-provider-activities.ts';
import { closeOpenLookups, finishOpenLookups, recoverLookups } from './open-lookups-activities.ts';
import { createRowPreparer } from './prepare-row-activities.ts';
import type {
  PreparedRow,
  RowInput,
  RunInput,
  StepInput,
  StepResult,
  UnpreparedRow,
} from './run-steps.ts';
import { settleRow } from './settle-row.ts';

type RunState = Awaited<ReturnType<typeof readRun>>;
type RowReference = RunInput & { rowId: string };

export type RunRecordActivities = {
  readRun: (run: RunInput) => Promise<RunState | null>;
  beginRun: (run: RunInput) => Promise<boolean>;
  takeRows: (
    request: RunInput & { openRowIds: readonly string[]; limit: number },
  ) => Promise<TakenRows>;
  requeueRow: (request: RowReference & { neededMicros: number | null }) => Promise<void>;
  changeRunStatus: (change: RunStatusChange) => Promise<boolean>;
  closeLookup: (step: StepInput) => Promise<StepResult>;
  closeOpenLookups: (run: RunInput) => Promise<void>;
  settleCell: (request: RowInput & { isBroken: boolean }) => Promise<void>;
};

export type LookupActivities = {
  prepareRow: (row: UnpreparedRow) => Promise<PreparedRow>;
  lookupProvider: (step: StepInput) => Promise<StepResult>;
  finishOpenLookups: (run: RunInput) => Promise<void>;
  recoverLookups: (run: RunInput) => Promise<void>;
};

export type EnrichmentRunActivities = RunRecordActivities & LookupActivities;

export function createEnrichmentRunActivities(context: LookupContext): EnrichmentRunActivities {
  const { database, now } = context;
  return {
    readRun: async (run) => (await readRun(database, run)) ?? null,
    beginRun: (run) => beginRun(database, run),
    takeRows: (request) => takeRows(database, { ...request, at: now() }),
    requeueRow: (request) => requeueRow(database, request),
    changeRunStatus: (change) => changeRunStatus(database, change),
    closeLookup: (step) => closeStep(context, step),
    closeOpenLookups: (run) => closeOpenLookups(context, run),
    settleCell: (request) => settleRow(database, request),
    prepareRow: createRowPreparer(context),
    lookupProvider: (step) => lookUpStep(context, step),
    finishOpenLookups: (run) => finishOpenLookups(context, run),
    recoverLookups: (run) => recoverLookups(context, run),
  };
}
