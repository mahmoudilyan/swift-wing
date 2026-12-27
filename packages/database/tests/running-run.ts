import { eq, sum } from 'drizzle-orm';
import type { Database } from '../src/create-database.ts';
import {
  changeRunStatus,
  findRun,
  releaseLookup,
  reserveLookup,
  settleLookup,
  startRun,
} from '../src/index.ts';
import type { LookupRequest, LookupSettlement, RunStatus } from '../src/index.ts';
import { lookups } from '../src/schema/index.ts';
import { createSheetFixture } from './sheet-fixture.ts';

type RunningRunOptions = NonNullable<Parameters<typeof createSheetFixture>[1]> & {
  spendingLimitMicros?: number;
};

export const december = new Date('2026-12-15T12:00:00Z');
export const january = new Date('2027-01-15T12:00:00Z');
export const found = { status: 'found', costMicros: 7000, value: 'ada@example.com' } as const;

async function startFullRun(
  database: Database,
  { spendingLimitMicros, ...options }: RunningRunOptions,
) {
  const fixture = await createSheetFixture(database, options);
  const result = await startRun(database, {
    workspaceId: fixture.workspaceId,
    versionId: fixture.versionId,
    columnName: 'Work email',
    kind: 'full',
    rowIds: fixture.rowIds,
    spendingLimitMicros: spendingLimitMicros ?? null,
  });
  if (result.status !== 'started') {
    throw new Error(`The run did not start: ${result.status}`);
  }
  return { ...fixture, runId: result.runId };
}

export async function startRunningRun(database: Database, options: RunningRunOptions = {}) {
  const run = await startFullRun(database, options);
  const { workspaceId, runId, rowIds } = run;

  function rowIdAt(rowIndex: number) {
    const rowId = rowIds[rowIndex];
    if (rowId === undefined) {
      throw new Error(`The run has no row ${String(rowIndex)}`);
    }
    return rowId;
  }

  async function move(from: RunStatus, to: Exclude<RunStatus, 'paused'>, revision: number) {
    if (!(await changeRunStatus(database, { workspaceId, runId, revision, from, to }))) {
      throw new Error(`The run did not move to ${to}`);
    }
  }

  function reserve(rowIndex: number, overrides: Partial<LookupRequest> = {}) {
    return reserveLookup(database, {
      workspaceId,
      runId,
      rowId: rowIdAt(rowIndex),
      pass: 1,
      position: 1,
      endpointId: 'finder',
      inputHash: `hash-${String(rowIndex)}`,
      priceMicros: 7000,
      tokenFingerprint: 'fingerprint',
      at: december,
      ...overrides,
    });
  }

  async function send(rowIndex: number, overrides?: Partial<LookupRequest>) {
    const reservation = await reserve(rowIndex, overrides);
    if (reservation.kind !== 'send') {
      throw new Error(`The lookup was not reserved: ${reservation.kind}`);
    }
    return reservation.lookupId;
  }

  function settle(rowIndex: number, lookupId: string, answer: LookupSettlement['answer'] = found) {
    return settleLookup(database, {
      workspaceId,
      runId,
      rowId: rowIdAt(rowIndex),
      lookupId,
      answer,
    });
  }

  function release(rowIndex: number, lookupId: string, rateLimitedUntil: Date | null = null) {
    return releaseLookup(database, {
      workspaceId,
      runId,
      rowId: rowIdAt(rowIndex),
      lookupId,
      rateLimitedUntil,
    });
  }

  await move('starting', 'running', 0);
  return {
    ...run,
    rowIdAt,
    reserve,
    send,
    settle,
    release,
    stop: () => move('running', 'stopping', 1),
  };
}

export type RunningRun = Awaited<ReturnType<typeof startRunningRun>>;

export async function readMoney(
  database: Database,
  { workspaceId, runId }: Pick<RunningRun, 'workspaceId' | 'runId'>,
) {
  const [total] = await database
    .select({ costMicros: sum(lookups.costMicros).mapWith(Number) })
    .from(lookups)
    .where(eq(lookups.runId, runId));
  const result = await findRun(database, { workspaceId, runId });
  return {
    reservedMicros: result?.run.reservedMicros,
    spentMicros: result?.run.spentMicros,
    costMicros: total?.costMicros ?? 0,
  };
}
