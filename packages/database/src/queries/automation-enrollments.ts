import { and, asc, eq, exists, inArray, isNull, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import type { SQL, SQLWrapper } from 'drizzle-orm';
import { findLatestTime, findNextTime, readLookupOutput } from '@swift-wing/shared';
import type { ColumnOutput, WorkflowDefinition } from '@swift-wing/shared';
import type { Database, Transaction } from '../create-database.ts';
import {
  events,
  sheetRows,
  sheets,
  signalHits,
  trackedSignals,
  workflowBatches,
  workflowEnrollments,
  workflows,
  workspaces,
} from '../schema/index.ts';
import type { workflowStartKind } from '../schema/index.ts';
import { removeLeavers } from './automation-leavers.ts';
import { lockWorkflow, readVersion } from './automation-versions.ts';
import type { LockedWorkflow, WorkflowReference } from './automation-versions.ts';
import { isOneOf } from './id-lists.ts';

type StartKind = (typeof workflowStartKind.enumValues)[number];
type EventRow = typeof events.$inferSelect;
type BatchCause = { eventId: string } | { scheduledFor: Date } | { requestId: string };
type Workflow = Pick<LockedWorkflow, 'id' | 'workspaceId' | 'versionId' | 'definition'>;

const maximumDepth = 5;
const maximumAttempts = 10;
const minuteMs = 60_000;
const longestImportMs = 60 * minuteMs;

const startKinds: Partial<Record<EventRow['kind'], StartKind>> = {
  lead_joined_list: 'lead_joins_list',
  value_found: 'value_found',
  lookup_found_nothing: 'lookup_finds_nothing',
  signal_happened: 'signal_happens',
};

function isInLiveWorkspace(database: Pick<Database, 'select'>, workspaceId: SQLWrapper) {
  return inArray(
    workspaceId,
    database.select({ id: workspaces.id }).from(workspaces).where(isNull(workspaces.deletedAt)),
  );
}

async function insertBatch(
  transaction: Transaction,
  workflow: Workflow,
  { cause, depth }: { cause: BatchCause; depth: number },
) {
  const [batch] = await transaction
    .insert(workflowBatches)
    .values({
      ...cause,
      depth,
      workflowId: workflow.id,
      versionId: workflow.versionId,
      leadCount: 0,
    })
    .onConflictDoNothing()
    .returning({ id: workflowBatches.id });
  return batch?.id;
}

async function enroll(
  transaction: Transaction,
  { id: workflowId, workspaceId, versionId, definition }: Workflow,
  {
    batch,
    sheetId,
    rows,
  }: { batch: { cause: BatchCause; depth: number }; sheetId: string; rows?: SQL | undefined },
): Promise<number | undefined> {
  const batchId = await insertBatch(
    transaction,
    { id: workflowId, workspaceId, versionId, definition },
    batch,
  );
  if (batchId === undefined) {
    return undefined;
  }
  const firstStepId = definition.steps[0]?.id ?? null;
  const { rowCount } = await transaction
    .insert(workflowEnrollments)
    .select(
      transaction
        .select({
          id: sql`uuidv7()`.as('id'),
          workspaceId: sql`${workspaceId}::uuid`.as('workspace_id'),
          workflowId: sql`${workflowId}::uuid`.as('workflow_id'),
          versionId: sql`${versionId}::uuid`.as('version_id'),
          batchId: sql`${batchId}::uuid`.as('batch_id'),
          sheetId: sheetRows.sheetId,
          rowId: sheetRows.id,
          status: sql`'queued'::enrollment_status`.as('status'),
          currentStepId: sql`${firstStepId}::uuid`.as('current_step_id'),
          wakeAt: sql`null::timestamptz`.as('wake_at'),
          createdAt: sql`now()`.as('created_at'),
          finishedAt: sql`null::timestamptz`.as('finished_at'),
        })
        .from(sheetRows)
        .innerJoin(
          sheets,
          and(
            eq(sheets.id, sheetRows.sheetId),
            eq(sheets.workspaceId, workspaceId),
            isNull(sheets.deletedAt),
          ),
        )
        .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt), rows))
        .orderBy(asc(sheetRows.id)),
    )
    .onConflictDoNothing();
  const leadCount = rowCount ?? 0;
  if (leadCount > 0) {
    await transaction
      .update(workflowBatches)
      .set({ leadCount })
      .where(eq(workflowBatches.id, batchId));
    await cancelOlder(transaction, { workflowId, batchId });
  }
  return leadCount;
}

async function cancelOlder(
  transaction: Transaction,
  { workflowId, batchId }: { workflowId: string; batchId: string },
) {
  const startedAgain = transaction
    .select({ rowId: workflowEnrollments.rowId })
    .from(workflowEnrollments)
    .where(eq(workflowEnrollments.batchId, batchId));
  await transaction
    .update(workflowEnrollments)
    .set({ status: 'cancelled' })
    .where(
      and(
        eq(workflowEnrollments.workflowId, workflowId),
        eq(workflowEnrollments.status, 'stopped'),
        ne(workflowEnrollments.batchId, batchId),
        inArray(workflowEnrollments.rowId, startedAgain),
      ),
    );
}

function listensToSignal(transaction: Transaction, signalId: string) {
  const isChosen = sql`${trackedSignals.actions} @> jsonb_build_array(
    jsonb_build_object('type', 'start_workflow', 'workflowId', ${workflows.id}::text))`;
  return or(
    isNull(workflows.startSignalId),
    eq(workflows.startSignalId, signalId),
    exists(
      transaction
        .select({ id: trackedSignals.id })
        .from(trackedSignals)
        .where(and(eq(trackedSignals.id, signalId), isChosen)),
    ),
  );
}

async function isMarkedWrong(transaction: Transaction, eventId: string) {
  const [hit] = await transaction
    .select({ wrongAt: signalHits.wrongAt })
    .from(signalHits)
    .where(eq(signalHits.eventId, eventId))
    .for('share');
  return (hit?.wrongAt ?? null) !== null;
}

function listensToOutput(output: ColumnOutput) {
  const lookupOutput = readLookupOutput(output);
  return lookupOutput === null ? sql`false` : eq(workflows.startOutput, lookupOutput);
}

async function lockListeners(transaction: Transaction, event: EventRow, startKind: StartKind) {
  const { workspaceId, sheetId, output, signalId, workflowId } = event;
  return transaction
    .select()
    .from(workflows)
    .where(
      and(
        eq(workflows.workspaceId, workspaceId),
        eq(workflows.startKind, startKind),
        isNull(workflows.deletedAt),
        lte(workflows.enabledSince, sql`(select occurred_at from events where id = ${event.id})`),
        or(isNull(workflows.startSheetId), eq(workflows.startSheetId, sheetId ?? '')),
        output === null ? undefined : listensToOutput(output),
        signalId === null ? undefined : listensToSignal(transaction, signalId),
        workflowId === null ? undefined : ne(workflows.id, workflowId),
      ),
    )
    .orderBy(asc(workflows.id))
    .for('share');
}

function acceptsEvent({ start }: WorkflowDefinition, { verification }: EventRow) {
  return start?.type !== 'value_found' || !start.verifiedOnly || verification === 'verified';
}

async function enrollFromEvent(transaction: Transaction, event: EventRow) {
  const startKind = startKinds[event.kind];
  const { sheetId, rowIds, depth, id: eventId } = event;
  if (startKind === undefined || sheetId === null || rowIds.length === 0) {
    return 0;
  }
  if (event.signalId !== null && (await isMarkedWrong(transaction, eventId))) {
    return 0;
  }
  let started = 0;
  for (const workflow of await lockListeners(transaction, event, startKind)) {
    const version = await readVersion(transaction, {
      workflowId: workflow.id,
      number: workflow.currentVersion,
    });
    if (acceptsEvent(version.definition, event)) {
      const batch = { cause: { eventId }, depth };
      const rows = isOneOf(sheetRows.id, rowIds);
      started +=
        (await enroll(transaction, { ...workflow, ...version }, { batch, sheetId, rows })) ?? 0;
    }
  }
  return started;
}

export type DeliveredEvent =
  | { status: 'delivered'; eventId: string; started: number }
  | { status: 'too_deep'; eventId: string }
  | { status: 'retry' | 'failed'; eventId: string; error: unknown }
  | { status: 'none' };

async function lockNextEvent(transaction: Transaction, at: Date) {
  const [event] = await transaction
    .select()
    .from(events)
    .where(
      and(
        isNull(events.deliveredAt),
        isNull(events.failedAt),
        or(isNull(events.retryAt), lte(events.retryAt, at)),
        isInLiveWorkspace(transaction, events.workspaceId),
      ),
    )
    .orderBy(asc(events.id))
    .limit(1)
    .for('update', { skipLocked: true });
  return event;
}

async function delayEvent(database: Database, eventId: string, at: Date) {
  const attempts = sql`${events.attempts} + 1`;
  const [delayed] = await database
    .update(events)
    .set({
      attempts,
      retryAt: sql`${at.toISOString()}::timestamptz
        + (2 ^ ${events.attempts}) * interval '1 minute'`,
      failedAt: sql`case when ${attempts} >= ${maximumAttempts}
        then ${at.toISOString()}::timestamptz end`,
    })
    .where(and(eq(events.id, eventId), isNull(events.deliveredAt)))
    .returning({ failedAt: events.failedAt });
  return delayed?.failedAt ? 'failed' : 'retry';
}

export async function deliverNextEvent(
  database: Database,
  { at }: { at: Date },
): Promise<DeliveredEvent> {
  let eventId: string | undefined;
  try {
    return await database.transaction(async (transaction): Promise<DeliveredEvent> => {
      const event = await lockNextEvent(transaction, at);
      if (event === undefined) {
        return { status: 'none' };
      }
      eventId = event.id;
      if (event.kind === 'lead_left_list') {
        await removeLeavers(transaction, event);
      }
      const isTooDeep = event.depth >= maximumDepth && startKinds[event.kind] !== undefined;
      const started = isTooDeep ? 0 : await enrollFromEvent(transaction, event);
      await transaction
        .update(events)
        .set({ deliveredAt: at, attempts: event.attempts + 1 })
        .where(eq(events.id, event.id));
      return isTooDeep
        ? { status: 'too_deep', eventId }
        : { status: 'delivered', eventId, started };
    });
  } catch (error) {
    if (eventId === undefined) {
      throw error;
    }
    return { status: await delayEvent(database, eventId, at), eventId, error };
  }
}

function joinedSince({ enabledSince, id, lastStartAt }: LockedWorkflow) {
  const since = Math.max(
    enabledSince?.getTime() ?? 0,
    (lastStartAt?.getTime() ?? 0) - longestImportMs,
  );
  return and(
    sql`${sheetRows.createdAt} > ${new Date(since).toISOString()}::timestamptz`,
    sql`not exists (select 1 from ${workflowEnrollments}
      where ${workflowEnrollments.sheetId} = ${sheetRows.sheetId}
        and ${workflowEnrollments.rowId} = ${sheetRows.id}
        and ${workflowEnrollments.workflowId} = ${id}::uuid)`,
  );
}

async function runSchedule(transaction: Transaction, workflow: LockedWorkflow, at: Date) {
  const { definition, nextStartAt } = workflow;
  const { start, timeZone } = definition;
  if (start?.type !== 'schedule' || start.sheetId === null || nextStartAt === null) {
    throw new Error('The workflow has no schedule');
  }
  const scheduledFor = findLatestTime(start, timeZone, at) ?? nextStartAt;
  const leadCount = await enroll(transaction, workflow, {
    batch: { cause: { scheduledFor }, depth: 0 },
    sheetId: start.sheetId,
    rows: start.leads === 'new' ? joinedSince(workflow) : undefined,
  });
  await transaction
    .update(workflows)
    .set({ lastStartAt: at, nextStartAt: findNextTime(start, timeZone, at) ?? null })
    .where(eq(workflows.id, workflow.id));
  return leadCount ?? 0;
}

export async function startNextSchedule(
  database: Database,
  { at, exceptIds }: { at: Date; exceptIds: readonly string[] },
): Promise<{ workflowId: string; started: number; error?: unknown } | undefined> {
  let workflowId: string | undefined;
  try {
    return await database.transaction(async (transaction) => {
      const [due] = await transaction
        .select({ id: workflows.id, workspaceId: workflows.workspaceId })
        .from(workflows)
        .where(
          and(
            lte(workflows.nextStartAt, at),
            exceptIds.length === 0 ? undefined : notInArray(workflows.id, [...exceptIds]),
            isInLiveWorkspace(transaction, workflows.workspaceId),
          ),
        )
        .orderBy(asc(workflows.nextStartAt))
        .limit(1)
        .for('no key update', { skipLocked: true });
      if (due === undefined) {
        return undefined;
      }
      workflowId = due.id;
      const workflow = await lockWorkflow(transaction, {
        workspaceId: due.workspaceId,
        workflowId,
      });
      if (workflow === undefined) {
        throw new Error('A deleted workflow is due');
      }
      return { workflowId, started: await runSchedule(transaction, workflow, at) };
    });
  } catch (error) {
    if (workflowId === undefined) {
      throw error;
    }
    return { workflowId, started: 0, error };
  }
}

export type StartByHandResult =
  | { status: 'started'; started: number; skipped: number }
  | { status: 'not_found' | 'off' | 'not_by_hand' | 'other_list' };

async function findHandBatch(
  transaction: Transaction,
  { workflowId, requestId }: { workflowId: string; requestId: string },
) {
  const [batch] = await transaction
    .select({ started: workflowBatches.leadCount })
    .from(workflowBatches)
    .where(
      and(eq(workflowBatches.workflowId, workflowId), eq(workflowBatches.requestId, requestId)),
    );
  return batch?.started;
}

function findHandProblem({ definition, enabledSince }: LockedWorkflow, sheetId: string) {
  const { start } = definition;
  if (start?.type !== 'by_hand') {
    return 'not_by_hand';
  }
  if (enabledSince === null) {
    return 'off';
  }
  return start.sheetId === null || start.sheetId === sheetId ? undefined : 'other_list';
}

export function startByHand(
  database: Database,
  {
    requestId,
    sheetId,
    rowIds,
    ...reference
  }: WorkflowReference & { requestId: string; sheetId: string; rowIds: readonly string[] },
): Promise<StartByHandResult> {
  const chosen = [...new Set(rowIds)];
  return database.transaction(async (transaction): Promise<StartByHandResult> => {
    const workflow = await lockWorkflow(transaction, reference, 'share');
    if (workflow === undefined) {
      return { status: 'not_found' };
    }
    const request = { workflowId: workflow.id, requestId };
    const earlier = await findHandBatch(transaction, request);
    const problem = earlier === undefined ? findHandProblem(workflow, sheetId) : undefined;
    if (problem !== undefined) {
      return { status: problem };
    }
    const started =
      earlier ??
      (await enroll(transaction, workflow, {
        batch: { cause: { requestId }, depth: 0 },
        sheetId,
        rows: isOneOf(sheetRows.id, chosen),
      })) ??
      (await findHandBatch(transaction, request)) ??
      0;
    return { status: 'started', started, skipped: Math.max(0, chosen.length - started) };
  });
}

export function activateEnrollments(
  database: Database,
  { at, limit }: { at: Date; limit: number },
): Promise<string[]> {
  return database.transaction(async (transaction) => {
    const inTurn = transaction
      .select({
        id: workflowEnrollments.id,
        turn: sql`row_number() over (partition by ${workflowEnrollments.workspaceId}
          order by ${workflowEnrollments.id})`.as('turn'),
      })
      .from(workflowEnrollments)
      .where(
        and(
          eq(workflowEnrollments.status, 'queued'),
          isInLiveWorkspace(transaction, workflowEnrollments.workspaceId),
        ),
      )
      .as('in_turn');
    const chosen = await transaction
      .select({ id: inTurn.id })
      .from(inTurn)
      .orderBy(asc(inTurn.turn), asc(inTurn.id))
      .limit(limit);
    const locked = await transaction
      .select({ id: workflowEnrollments.id })
      .from(workflowEnrollments)
      .where(
        and(
          isOneOf(
            workflowEnrollments.id,
            chosen.map(({ id }) => id),
          ),
          eq(workflowEnrollments.status, 'queued'),
        ),
      )
      .orderBy(asc(workflowEnrollments.id))
      .for('no key update', { skipLocked: true });
    return wake(
      transaction,
      locked.map(({ id }) => id),
      at,
    );
  });
}

async function wake(transaction: Transaction, enrollmentIds: readonly string[], wakeAt: Date) {
  if (enrollmentIds.length > 0) {
    await transaction
      .update(workflowEnrollments)
      .set({ status: 'active', wakeAt })
      .where(isOneOf(workflowEnrollments.id, enrollmentIds));
  }
  return [...enrollmentIds];
}

export function wakeOverdue(
  database: Database,
  { at, limit }: { at: Date; limit: number },
): Promise<string[]> {
  return database.transaction(async (transaction) => {
    const overdue = await transaction
      .select({ id: workflowEnrollments.id })
      .from(workflowEnrollments)
      .where(
        and(
          eq(workflowEnrollments.status, 'active'),
          lte(workflowEnrollments.wakeAt, new Date(at.getTime() - 2 * minuteMs)),
        ),
      )
      .orderBy(asc(workflowEnrollments.wakeAt))
      .limit(limit)
      .for('no key update', { skipLocked: true });
    return wake(
      transaction,
      overdue.map(({ id }) => id),
      new Date(at.getTime() + 10 * minuteMs),
    );
  });
}
