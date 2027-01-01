import type { TakenRow } from '@swift-wing/database';
import { runWaterfall } from '@swift-wing/enrichment';
import { condition } from '@temporalio/workflow';
import { lookupActivities, optionalActivities, recordActivities } from './proxied-activities.ts';
import type { BlockReason, PreparedRow, RunInput, StepInput, UnpreparedRow } from './run-steps.ts';

export type RowControl = {
  canGoOn: () => boolean;
  block: (reason: BlockReason) => void;
  reread: () => void;
};

type RowEnd =
  { kind: 'settle'; isBroken: boolean } | { kind: 'requeue'; neededMicros: number | null };

const { closeLookup, requeueRow, settleCell } = recordActivities;
const { lookupProvider } = lookupActivities;
const { prepareRow } = optionalActivities;

const requeued = { kind: 'requeue', neededMicros: null } as const;
const settled = { kind: 'settle', isBroken: false } as const;
const broken = { kind: 'settle', isBroken: true } as const;
const maximumPrepareWaits = 10;
const maximumRefusals = 3;
const shortestWaitMs = 500;
const longestBackoffMs = 5000;

async function pause(control: RowControl, waits: number, milliseconds: number) {
  const backoffMs = Math.min(longestBackoffMs, shortestWaitMs * 2 ** waits);
  await condition(() => !control.canGoOn(), Math.max(milliseconds, backoffMs));
}

function giveUpPreparing({ needed }: UnpreparedRow) {
  return needed === 'domain' ? 'ready' : 'unreadable';
}

async function askToPrepare(row: UnpreparedRow): Promise<PreparedRow> {
  try {
    return await prepareRow(row);
  } catch {
    return { kind: giveUpPreparing(row) };
  }
}

async function prepare(row: UnpreparedRow, control: RowControl): Promise<RowEnd | null> {
  let refusals = 0;
  for (let waits = 0; waits < maximumPrepareWaits && refusals < maximumRefusals; waits += 1) {
    if (!control.canGoOn()) {
      return requeued;
    }
    const prepared = await askToPrepare(row);
    switch (prepared.kind) {
      case 'ready':
        return null;
      case 'unreadable':
        return broken;
      case 'blocked':
        control.block(prepared.reason);
        return requeued;
      case 'wait':
        refusals += Number(prepared.wasRefused);
        if (refusals < maximumRefusals) {
          await pause(control, waits, prepared.milliseconds);
        }
    }
  }
  return giveUpPreparing(row) === 'ready' ? null : broken;
}

async function lookUp(step: StepInput) {
  try {
    return await lookupProvider(step);
  } catch {
    return closeLookup(step);
  }
}

async function tryStep(step: StepInput, control: RowControl): Promise<RowEnd | null> {
  for (let waits = 0; control.canGoOn(); waits += 1) {
    const result = await lookUp(step);
    switch (result.kind) {
      case 'next':
        return null;
      case 'ended':
        return settled;
      case 'broken':
        return broken;
      case 'no_room':
        return { kind: 'requeue', neededMicros: result.neededMicros };
      case 'run_not_running':
        control.reread();
        return requeued;
      case 'blocked':
        control.block(result.reason);
        return requeued;
      case 'wait':
        await pause(control, waits, result.milliseconds);
    }
  }
  return requeued;
}

export async function runRow(
  run: RunInput,
  { needed, pass, rowId }: TakenRow,
  { control, positions }: { control: RowControl; positions: readonly number[] },
): Promise<void> {
  const row = { ...run, rowId, pass };
  const refused = needed === null ? null : await prepare({ ...row, needed }, control);
  const end =
    refused ??
    (await runWaterfall(positions, (position) => tryStep({ ...row, position }, control))) ??
    settled;
  if (end.kind === 'settle') {
    await settleCell({ ...row, isBroken: end.isBroken });
  } else {
    await requeueRow({ ...run, rowId, neededMicros: end.neededMicros });
  }
}
