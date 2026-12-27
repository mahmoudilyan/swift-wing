import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { lookups, runCells, runs, sheets, workspaces } from '../schema/index.ts';
import { fitsAllowance, lockCredits } from './credits.ts';
import { listUsableSteps, readRun } from './run-engine.ts';
import type { RunReference } from './run-reference.ts';
import { changeRunStatus, lockRun } from './run-status.ts';
import type { PauseReason, RunStatus } from './run-status.ts';
import { usageMonth } from './usage.ts';

const activeStatuses: readonly RunStatus[] = ['starting', 'running', 'stopping', 'ending'];
const servicePauses: readonly PauseReason[] = [
  'service_unavailable',
  'provider_unavailable',
  'provider_price',
];

function listOwnedRuns(database: Pick<Database, 'select'>, filter: SQL | undefined) {
  return database
    .select({ workspaceId: sheets.workspaceId, runId: runs.id })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(workspaces, eq(workspaces.id, sheets.workspaceId))
    .where(filter)
    .orderBy(asc(runs.createdAt), asc(runs.id));
}

export function listRunsToSignal(database: Database): Promise<RunReference[]> {
  const openLookups = database
    .select({ id: lookups.id })
    .from(lookups)
    .where(and(eq(lookups.runId, runs.id), eq(lookups.status, 'in_progress')));
  return listOwnedRuns(
    database,
    or(inArray(runs.status, [...activeStatuses]), exists(openLookups)),
  );
}

function listRunsWaitingForCredits(
  database: Database,
  { at, workspaceId }: { at: Date; workspaceId?: string },
) {
  const heldBack = database
    .select({ id: lookups.id })
    .from(lookups)
    .where(
      and(
        eq(lookups.runId, runs.id),
        inArray(lookups.status, ['waiting', 'in_progress']),
        gt(lookups.rateLimitedUntil, at),
      ),
    );
  return listOwnedRuns(
    database,
    and(
      eq(runs.status, 'paused'),
      eq(runs.pauseReason, 'workspace_allowance'),
      isNull(sheets.deletedAt),
      isNull(workspaces.deletedAt),
      notExists(heldBack),
      workspaceId === undefined ? undefined : eq(sheets.workspaceId, workspaceId),
    ),
  );
}

function resumeRunWithCredits(
  database: Database,
  { at, ...reference }: RunReference & { at: Date },
): Promise<boolean> {
  const { runId, workspaceId } = reference;
  return database.transaction(async (transaction) => {
    const credits = await lockCredits(transaction, { workspaceId, month: usageMonth(at) });
    await lockRun(transaction, runId);
    const run = await readRun(transaction, reference);
    if (run?.status !== 'paused' || run.pauseReason !== 'workspace_allowance') {
      return false;
    }
    const [firstStep] = await listUsableSteps(transaction, runId);
    const [queued] = await transaction
      .select({
        neededMicros:
          sql`coalesce(min(coalesce(${runCells.neededMicros}, ${firstStep?.priceMicros ?? 0})), 0)`.mapWith(
            Number,
          ),
      })
      .from(runCells)
      .where(and(eq(runCells.runId, runId), eq(runCells.status, 'queued')));
    if (!fitsAllowance(credits, queued?.neededMicros ?? 0)) {
      return false;
    }
    return changeRunStatus(transaction, {
      ...reference,
      revision: run.revision,
      from: 'paused',
      to: 'starting',
    });
  });
}

export async function resumeRunsWithCredits(
  database: Database,
  { at, workspaceId }: { at: Date; workspaceId?: string },
): Promise<RunReference[]> {
  const waiting = await listRunsWaitingForCredits(database, {
    at,
    ...(workspaceId === undefined ? {} : { workspaceId }),
  });
  const resumed: RunReference[] = [];
  for (const run of waiting) {
    if (await resumeRunWithCredits(database, { ...run, at })) {
      resumed.push(run);
    }
  }
  return resumed;
}

export async function resumeServicePausedRuns(database: Database): Promise<RunReference[]> {
  const paused = await listOwnedRuns(
    database,
    and(
      eq(runs.status, 'paused'),
      inArray(runs.pauseReason, [...servicePauses]),
      isNull(sheets.deletedAt),
      isNull(workspaces.deletedAt),
    ),
  );
  const resumed: RunReference[] = [];
  for (const reference of paused) {
    const isResumed = await database.transaction(async (transaction) => {
      await lockRun(transaction, reference.runId);
      const run = await readRun(transaction, reference);
      if (run?.status !== 'paused' || !servicePauses.some((name) => name === run.pauseReason)) {
        return false;
      }
      await transaction
        .update(runs)
        .set({ skippedEndpointIds: [] })
        .where(eq(runs.id, reference.runId));
      return changeRunStatus(transaction, {
        ...reference,
        revision: run.revision,
        from: 'paused',
        to: 'starting',
      });
    });
    if (isResumed) {
      resumed.push(reference);
    }
  }
  return resumed;
}

export async function sumLookupCosts(database: Database, { from, to }: { from: Date; to: Date }) {
  return database
    .select({
      workspaceId: sheets.workspaceId,
      micros: sql`sum(${lookups.costMicros})`.mapWith(Number),
    })
    .from(lookups)
    .innerJoin(runs, eq(runs.id, lookups.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(
      and(
        isNotNull(lookups.costMicros),
        eq(lookups.costSource, 'treg'),
        sql`${lookups.finishedAt} >= ${from.toISOString()}::timestamptz`,
        sql`${lookups.finishedAt} < ${to.toISOString()}::timestamptz`,
      ),
    )
    .groupBy(sheets.workspaceId);
}
