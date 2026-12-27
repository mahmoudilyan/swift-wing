import { findStep, leadFieldLabels } from '@swift-wing/shared';
import type { FieldReference, LookupOutput, WorkflowStep } from '@swift-wing/shared';
import { and, asc, eq, gt, inArray, isNull, max, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  runCells,
  runs,
  sheets,
  workflowBatches,
  workflowEnrollments,
  workflowLookups,
  workflowRuns,
  workflowStepResults,
  workflowVersions,
  workspaces,
} from '../schema/index.ts';
import { closeStep } from './automation-steps.ts';
import type { Verdict } from './automation-steps.ts';
import { ensureEnrichmentColumn, saveWaterfallVersion } from './enrichment-columns.ts';
import { isOneOf } from './id-lists.ts';
import { listLiveColumns } from './lead-filters.ts';
import type { LiveColumn } from './lead-filters.ts';
import { lockRequest } from './lock-list.ts';
import { listUsableSteps, readRun, skipEndpoint } from './run-engine.ts';
import type { RunReference } from './run-reference.ts';
import { changeRunStatus, finishedStatuses, lockRun } from './run-status.ts';
import { startRun } from './start-run.ts';

const gatherMs = 5000;
const largestRun = 500;
const finalStatuses = ['found', 'not_found', 'error', 'skipped'] as const;

export type FindStep = Extract<WorkflowStep, { type: 'find' }>;

export type LookupGroup = {
  workspaceId: string;
  workflowId: string;
  versionId: string;
  stepId: string;
  sheetId: string;
  output: LookupOutput;
};

export type StartedLookups = { runIds: string[]; enrollmentIds: string[] };

export async function listLookupGroups(
  database: Pick<Database, 'select'>,
  { at }: { at: Date },
): Promise<LookupGroup[]> {
  const oldest = new Date(at.getTime() - gatherMs).toISOString();
  return database
    .select({
      workspaceId: workflowEnrollments.workspaceId,
      workflowId: workflowEnrollments.workflowId,
      versionId: workflowEnrollments.versionId,
      stepId: workflowStepResults.stepId,
      sheetId: workflowLookups.sheetId,
      output: workflowLookups.output,
    })
    .from(workflowLookups)
    .innerJoin(workflowStepResults, eq(workflowStepResults.id, workflowLookups.stepResultId))
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, workflowEnrollments.workspaceId), isNull(workspaces.deletedAt)),
    )
    .where(
      and(
        isNull(workflowLookups.runId),
        eq(workflowStepResults.status, 'open'),
        eq(workflowEnrollments.status, 'active'),
      ),
    )
    .groupBy(
      workflowEnrollments.workspaceId,
      workflowEnrollments.workflowId,
      workflowEnrollments.versionId,
      workflowStepResults.stepId,
      workflowLookups.sheetId,
      workflowLookups.output,
    )
    .having(
      sql`count(*) >= ${largestRun} or min(${workflowLookups.createdAt}) <= ${oldest}::timestamptz`,
    )
    .orderBy(sql`min(${workflowLookups.createdAt})`);
}

async function lockWaiting(transaction: Transaction, group: LookupGroup) {
  return transaction
    .select({
      resultId: workflowLookups.stepResultId,
      enrollmentId: workflowEnrollments.id,
      batchId: workflowEnrollments.batchId,
      rowId: workflowLookups.rowId,
    })
    .from(workflowLookups)
    .innerJoin(workflowStepResults, eq(workflowStepResults.id, workflowLookups.stepResultId))
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .where(
      and(
        isNull(workflowLookups.runId),
        eq(workflowLookups.sheetId, group.sheetId),
        eq(workflowLookups.output, group.output),
        eq(workflowStepResults.status, 'open'),
        eq(workflowStepResults.stepId, group.stepId),
        eq(workflowEnrollments.status, 'active'),
        eq(workflowEnrollments.versionId, group.versionId),
      ),
    )
    .orderBy(asc(workflowEnrollments.id))
    .limit(largestRun)
    .for('no key update', { of: [workflowEnrollments, workflowLookups], skipLocked: true });
}

type Waiting = Awaited<ReturnType<typeof lockWaiting>>[number];

function findColumn(columns: readonly LiveColumn[], reference: FieldReference | undefined) {
  return columns.find(({ id, field }) =>
    reference?.kind === 'column' ? id === reference.columnId : field === reference?.field,
  );
}

export function resolveInputs(step: FindStep, columns: readonly LiveColumn[]) {
  const needed =
    step.output === 'company_domain' ? (['company'] as const) : (['name', 'company'] as const);
  const found = needed.map((name) => ({ name, column: findColumn(columns, step.inputs[name]) }));
  return {
    inputs: found.flatMap(({ name, column }) =>
      column === undefined ? [] : [{ name, columnId: column.id }],
    ),
    missing: found.find(({ column }) => column === undefined)?.name ?? 'company',
  };
}

async function prepareColumn(
  transaction: Transaction,
  { workspaceId, sheetId, output }: LookupGroup,
  step: FindStep,
): Promise<{ columnId: string } | { verdict: Verdict } | undefined> {
  const reference = { workspaceId, sheetId };
  const columns = await listLiveColumns(transaction, sheetId);
  const { inputs, missing } = resolveInputs(step, columns);
  const ensured = await ensureEnrichmentColumn(transaction, { ...reference, output, inputs });
  switch (ensured.status) {
    case 'added':
    case 'exists':
      return { columnId: ensured.columnId };
    case 'live_list':
      return { verdict: { kind: 'fail', code: 'live_list' } };
    case 'input_not_found': {
      const detail = { property: missing, label: leadFieldLabels[missing] };
      return { verdict: { kind: 'fail', code: 'no_input_column', detail } };
    }
    case 'not_found':
      return undefined;
  }
}

async function attach(transaction: Transaction, runId: string, waiting: readonly Waiting[]) {
  if (waiting.length > 0) {
    await transaction
      .update(workflowLookups)
      .set({ runId })
      .where(
        isOneOf(
          workflowLookups.stepResultId,
          waiting.map(({ resultId }) => resultId),
        ),
      );
  }
}

async function attachHeld(
  transaction: Transaction,
  { columnId, waiting }: { columnId: string; waiting: readonly Waiting[] },
) {
  const held = await transaction
    .select({ rowId: runCells.rowId, runId: runCells.runId })
    .from(runCells)
    .where(
      and(
        eq(runCells.heldColumnId, columnId),
        isOneOf(
          runCells.rowId,
          waiting.map(({ rowId }) => rowId),
        ),
      ),
    );
  for (const runId of new Set(held.map((cell) => cell.runId))) {
    const rowIds = held.filter((cell) => cell.runId === runId).map(({ rowId }) => rowId);
    await attach(
      transaction,
      runId,
      waiting.filter(({ rowId }) => rowIds.includes(rowId)),
    );
  }
  return waiting.filter(({ rowId }) => held.every((cell) => cell.rowId !== rowId));
}

async function findDepth(transaction: Transaction, waiting: readonly Waiting[]) {
  const [deepest] = await transaction
    .select({ depth: max(workflowBatches.depth) })
    .from(workflowBatches)
    .where(
      isOneOf(
        workflowBatches.id,
        waiting.map(({ batchId }) => batchId),
      ),
    );
  return deepest?.depth ?? 0;
}

async function startGroupRun(
  transaction: Transaction,
  { workspaceId, sheetId, workflowId, stepId }: LookupGroup,
  { columnId, waiting }: { columnId: string; waiting: readonly Waiting[] },
) {
  const saved = await saveWaterfallVersion(transaction, { workspaceId, sheetId, columnId });
  if (saved === undefined || waiting.length === 0) {
    return undefined;
  }
  const started = await startRun(transaction, {
    workspaceId,
    versionId: saved.versionId,
    columnName: saved.columnName,
    kind: 'full',
    rowIds: waiting.map(({ rowId }) => rowId),
    spendingLimitMicros: null,
  });
  if (started.status !== 'started') {
    return undefined;
  }
  const { runId } = started;
  await transaction
    .insert(workflowRuns)
    .values({ runId, workflowId, stepId, depth: await findDepth(transaction, waiting) });
  await attach(transaction, runId, waiting);
  return runId;
}

async function wakeNow(transaction: Transaction, enrollmentIds: readonly string[], at: Date) {
  await transaction
    .update(workflowEnrollments)
    .set({ wakeAt: at })
    .where(isOneOf(workflowEnrollments.id, enrollmentIds));
}

export function startLookupRun(
  database: Database,
  { at, ...group }: LookupGroup & { at: Date },
): Promise<StartedLookups> {
  return database.transaction(async (transaction): Promise<StartedLookups> => {
    await lockRequest(transaction, `lookups ${group.versionId} ${group.stepId} ${group.sheetId}`);
    const waiting = await lockWaiting(transaction, group);
    const [version] = await transaction
      .select({ definition: workflowVersions.definition })
      .from(workflowVersions)
      .where(eq(workflowVersions.id, group.versionId));
    if (waiting.length === 0 || version === undefined) {
      return { runIds: [], enrollmentIds: [] };
    }
    const { definition } = version;
    const step = findStep(definition, group.stepId);
    if (step?.type !== 'find') {
      throw new Error('A lookup waits at a step that looks nothing up');
    }
    const enrollmentIds = waiting.map(({ enrollmentId }) => enrollmentId);
    const prepared = await prepareColumn(transaction, group, step);
    if (prepared === undefined) {
      await wakeNow(transaction, enrollmentIds, at);
      return { runIds: [], enrollmentIds };
    }
    if ('verdict' in prepared) {
      for (const { enrollmentId: id, resultId } of waiting) {
        const enrollment = { id, workflowId: group.workflowId, workspaceId: group.workspaceId };
        const { verdict } = prepared;
        await closeStep(transaction, { enrollment, definition, step, resultId, verdict, at });
      }
      return { runIds: [], enrollmentIds };
    }
    const { columnId } = prepared;
    const free = await attachHeld(transaction, { columnId, waiting });
    const runId = await startGroupRun(transaction, group, { columnId, waiting: free });
    return { runIds: runId === undefined ? [] : [runId], enrollmentIds: [] };
  });
}

export function wakeSettledLookups(
  database: Database,
  { at, limit }: { at: Date; limit: number },
): Promise<string[]> {
  return database.transaction(async (transaction) => {
    const settled = await transaction
      .select({ id: workflowEnrollments.id })
      .from(workflowEnrollments)
      .innerJoin(
        workflowStepResults,
        and(
          eq(workflowStepResults.enrollmentId, workflowEnrollments.id),
          eq(workflowStepResults.stepId, workflowEnrollments.currentStepId),
          eq(workflowStepResults.status, 'open'),
        ),
      )
      .innerJoin(workflowLookups, eq(workflowLookups.stepResultId, workflowStepResults.id))
      .innerJoin(runs, eq(runs.id, workflowLookups.runId))
      .leftJoin(
        runCells,
        and(eq(runCells.runId, runs.id), eq(runCells.rowId, workflowLookups.rowId)),
      )
      .where(
        and(
          eq(workflowEnrollments.status, 'active'),
          gt(workflowEnrollments.wakeAt, at),
          or(
            inArray(runCells.status, [...finalStatuses]),
            inArray(runs.status, [...finishedStatuses]),
          ),
        ),
      )
      .limit(limit)
      .for('no key update', { of: workflowEnrollments, skipLocked: true });
    const enrollmentIds = settled.map(({ id }) => id);
    await wakeNow(transaction, enrollmentIds, at);
    return enrollmentIds;
  });
}

export async function hasOpenLookups(database: Pick<Database, 'select'>, at: Date) {
  const [open] = await database
    .select({ id: workflowLookups.stepResultId })
    .from(workflowLookups)
    .innerJoin(workflowStepResults, eq(workflowStepResults.id, workflowLookups.stepResultId))
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .leftJoin(runs, eq(runs.id, workflowLookups.runId))
    .where(
      and(
        eq(workflowEnrollments.status, 'active'),
        gt(workflowEnrollments.wakeAt, at),
        eq(workflowStepResults.stepId, workflowEnrollments.currentStepId),
        eq(workflowStepResults.status, 'open'),
        sql`${runs.status} is distinct from 'paused'`,
      ),
    )
    .limit(1);
  return open !== undefined;
}

async function resumeWithout(
  database: Database,
  { endpointId, ...reference }: RunReference & { endpointId: string },
) {
  if ((await skipEndpoint(database, { ...reference, endpointId })) === 0) {
    return false;
  }
  return database.transaction(async (transaction) => {
    await lockRun(transaction, reference.runId);
    const run = await readRun(transaction, reference);
    const usable = await listUsableSteps(transaction, reference.runId);
    return run?.status === 'paused' && run.pauseReason !== null && usable.length > 0
      ? changeRunStatus(transaction, {
          ...reference,
          revision: run.revision,
          from: 'paused',
          to: 'starting',
        })
      : false;
  });
}

export async function resumeBlockedWorkflowRuns(database: Database): Promise<RunReference[]> {
  const blocked = await database
    .select({
      runId: runs.id,
      workspaceId: sheets.workspaceId,
      endpointId: runs.blockedEndpointId,
    })
    .from(workflowRuns)
    .innerJoin(runs, eq(runs.id, workflowRuns.runId))
    .innerJoin(sheets, and(eq(sheets.id, runs.sheetId), isNull(sheets.deletedAt)))
    .where(
      and(
        eq(runs.status, 'paused'),
        eq(runs.kind, 'full'),
        inArray(runs.pauseReason, ['provider_price', 'provider_unavailable']),
      ),
    )
    .orderBy(asc(runs.id));
  const resumed: RunReference[] = [];
  for (const { endpointId, ...reference } of blocked) {
    if (endpointId !== null && (await resumeWithout(database, { ...reference, endpointId }))) {
      resumed.push(reference);
    }
  }
  return resumed;
}
