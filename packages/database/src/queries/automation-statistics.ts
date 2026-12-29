import { describeFailure, describeStartsWhen, findStep } from '@swift-wing/shared';
import type {
  WorkflowDefinition,
  WorkflowFailureCode,
  WorkflowFilter,
  WorkflowState,
  WorkflowStatistics,
  WorkflowSummary,
} from '@swift-wing/shared';
import { workflowFailureCodeSchema } from '@swift-wing/shared';
import { and, count, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  lookups,
  runs,
  sheets,
  workflowEnrollments,
  workflowLookups,
  workflowRuns,
  workflows,
  workflowStepResults,
  workflowVersions,
} from '../schema/index.ts';
import { isOneOf } from './id-lists.ts';
import { listSignalNames } from './signal-names.ts';
import { monthStart, usageMonth } from './usage.ts';

type Reader = Pick<Database, 'select' | 'selectDistinctOn'>;
type Facts = { id: string; definition: WorkflowDefinition };
type Moment = { at: Date };

const byWorkflow = { workflowId: workflowEnrollments.workflowId };

function countWhere(filter: SQL) {
  return sql`count(*) filter (where ${filter})`.mapWith(Number);
}

export function readFailureCode(code: string | null): WorkflowFailureCode {
  return workflowFailureCodeSchema.catch('refused').parse(code);
}

function index<Row extends { workflowId: string | null }>(rows: readonly Row[]) {
  return new Map(rows.map((row) => [row.workflowId ?? '', row]));
}

async function countStarted(database: Reader, ids: readonly string[], { at }: Moment) {
  const rows = await database
    .select({
      ...byWorkflow,
      started: count(),
      finished: countWhere(sql`${workflowEnrollments.status} = 'finished'`),
    })
    .from(workflowEnrollments)
    .where(
      and(
        isOneOf(workflowEnrollments.workflowId, ids),
        gte(workflowEnrollments.createdAt, monthStart(at)),
      ),
    )
    .groupBy(workflowEnrollments.workflowId);
  return index(rows);
}

async function countMoving(database: Reader, ids: readonly string[]) {
  const isWaiting = sql`${workflowStepResults.outcome} = 'waiting'`;
  const rows = await database
    .select({
      ...byWorkflow,
      total: count(),
      waiting: countWhere(isWaiting),
      nextWakeAt: sql`min(${workflowEnrollments.wakeAt}) filter (where ${isWaiting})`.mapWith(
        workflowEnrollments.wakeAt,
      ),
    })
    .from(workflowEnrollments)
    .leftJoin(
      workflowStepResults,
      and(
        eq(workflowStepResults.enrollmentId, workflowEnrollments.id),
        eq(workflowStepResults.stepId, workflowEnrollments.currentStepId),
        eq(workflowStepResults.status, 'open'),
      ),
    )
    .where(
      and(
        isOneOf(workflowEnrollments.workflowId, ids),
        inArray(workflowEnrollments.status, ['queued', 'active']),
      ),
    )
    .groupBy(workflowEnrollments.workflowId);
  return index(rows);
}

async function findPauses(database: Reader, ids: readonly string[]) {
  const forCredits = sql`${runs.pauseReason} = 'workspace_allowance'`;
  const rows = await database
    .select({ ...byWorkflow, forCredits: countWhere(forCredits), total: count() })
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
    .innerJoin(
      runs,
      and(
        eq(runs.id, workflowLookups.runId),
        eq(runs.status, 'paused'),
        sql`${runs.pauseReason} is distinct from 'spending_limit'`,
      ),
    )
    .where(
      and(isOneOf(workflowEnrollments.workflowId, ids), eq(workflowEnrollments.status, 'active')),
    )
    .groupBy(workflowEnrollments.workflowId);
  return index(rows);
}

const ofOpenFailures = and(
  eq(workflowStepResults.status, 'failed'),
  eq(workflowEnrollments.status, 'stopped'),
);

async function findFailures(database: Reader, ids: readonly string[]) {
  const totals = database
    .select({
      workflowId: workflowStepResults.workflowId,
      stepId: workflowStepResults.stepId,
      code: workflowStepResults.failureCode,
      detail: workflowStepResults.failureDetail,
      total: count().as('total'),
    })
    .from(workflowStepResults)
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .where(and(isOneOf(workflowStepResults.workflowId, ids), ofOpenFailures))
    .groupBy(
      workflowStepResults.workflowId,
      workflowStepResults.stepId,
      workflowStepResults.failureCode,
      workflowStepResults.failureDetail,
    )
    .as('failures');
  const rows = await database
    .selectDistinctOn([totals.workflowId], {
      workflowId: totals.workflowId,
      stepId: totals.stepId,
      code: totals.code,
      detail: totals.detail,
      total: sql`sum(${totals.total}) over (partition by ${totals.workflowId})`.mapWith(Number),
    })
    .from(totals)
    .orderBy(totals.workflowId, desc(totals.total), totals.stepId);
  return index(rows);
}

export async function sumCredits(database: Reader, ids: readonly string[], { at }: Moment) {
  const rows = await database
    .select({
      workflowId: workflowRuns.workflowId,
      micros: sql`sum(${lookups.costMicros})`.mapWith(Number),
    })
    .from(workflowRuns)
    .innerJoin(
      lookups,
      and(eq(lookups.runId, workflowRuns.runId), eq(lookups.usageMonth, usageMonth(at))),
    )
    .where(isOneOf(workflowRuns.workflowId, ids))
    .groupBy(workflowRuns.workflowId);
  return index(rows);
}

async function findLastFinished(database: Reader, ids: readonly string[]) {
  const last = database
    .select({ at: workflowEnrollments.finishedAt })
    .from(workflowEnrollments)
    .where(
      and(
        eq(workflowEnrollments.workflowId, workflows.id),
        eq(workflowEnrollments.status, 'finished'),
      ),
    )
    .orderBy(desc(workflowEnrollments.finishedAt))
    .limit(1);
  const rows = await database
    .select({ workflowId: workflows.id, at: sql`${last}`.mapWith(workflowEnrollments.finishedAt) })
    .from(workflows)
    .where(isOneOf(workflows.id, ids));
  return index(rows);
}

async function findDeletedLists(database: Reader, found: readonly Facts[]) {
  const wanted = found.flatMap(({ definition }) => definition.start?.sheetId ?? []);
  const live = await database
    .select({ id: sheets.id })
    .from(sheets)
    .where(and(isOneOf(sheets.id, wanted), isNull(sheets.deletedAt)));
  return new Set(wanted.filter((id) => live.every((list) => list.id !== id)));
}

async function gatherFacts(database: Reader, found: readonly Facts[], moment: Moment) {
  const ids = found.map(({ id }) => id);
  const [started, moving, pauses, failures, credits, finished, deletedLists] = await Promise.all([
    countStarted(database, ids, moment),
    countMoving(database, ids),
    findPauses(database, ids),
    findFailures(database, ids),
    sumCredits(database, ids, moment),
    findLastFinished(database, ids),
    findDeletedLists(database, found),
  ]);
  return { started, moving, pauses, failures, credits, finished, deletedLists };
}

type AllFacts = Awaited<ReturnType<typeof gatherFacts>>;

const noneStarted = { started: 0, finished: 0 };
const nothing = { reason: null, failedStepId: null, leadCount: 0, at: null };

type Condition = Omit<WorkflowState, 'onTheirWay'>;

function describeProblem(
  { id, definition }: Facts,
  { failures, deletedLists }: AllFacts,
): Condition | undefined {
  const failure = failures.get(id);
  if (failure !== undefined) {
    const { code, detail, stepId, total } = failure;
    const step = findStep(definition, stepId);
    const { short } = describeFailure({ code: readFailureCode(code), detail, step });
    return { kind: 'failed', reason: short, failedStepId: stepId, leadCount: total, at: null };
  }
  return deletedLists.has(definition.start?.sheetId ?? '')
    ? { ...nothing, kind: 'list_deleted' }
    : undefined;
}

function describePause({ id }: Facts, { pauses }: AllFacts): Condition | undefined {
  const pause = pauses.get(id);
  if (pause === undefined) {
    return undefined;
  }
  return pause.forCredits > 0
    ? { ...nothing, kind: 'no_credits', leadCount: pause.forCredits }
    : { ...nothing, kind: 'our_problem', leadCount: pause.total };
}

function describeProgress({ id }: Facts, { moving, finished }: AllFacts): Condition {
  const progress = moving.get(id);
  if (progress !== undefined) {
    const { total, waiting, nextWakeAt } = progress;
    return total === waiting
      ? { ...nothing, kind: 'waiting', leadCount: total, at: toText(nextWakeAt) }
      : { ...nothing, kind: 'running', leadCount: total };
  }
  const last = finished.get(id)?.at ?? null;
  return { ...nothing, kind: last === null ? 'not_run' : 'finished', at: toText(last) };
}

function toText(at: Date | null) {
  return at?.toISOString() ?? null;
}

function describeState(workflow: Facts, facts: AllFacts): WorkflowState {
  const condition =
    describeProblem(workflow, facts) ??
    describePause(workflow, facts) ??
    describeProgress(workflow, facts);
  return { ...condition, onTheirWay: facts.moving.get(workflow.id)?.total ?? 0 };
}

export function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, String.raw`\$&`);
}

function matchFilter(database: Pick<Database, 'select'>, states: readonly WorkflowFilter[]) {
  const failed = database
    .select({ workflowId: workflowStepResults.workflowId })
    .from(workflowStepResults)
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .where(and(eq(workflowStepResults.workflowId, workflows.id), ofOpenFailures));
  const filters: Record<WorkflowFilter, SQL> = {
    on: sql`${workflows.enabledSince} is not null`,
    off: sql`${workflows.enabledSince} is null`,
    failed: sql`exists ${failed}`,
  };
  return states.length === 0 ? undefined : or(...states.map((state) => filters[state]));
}

export async function listWorkflows(
  database: Database,
  {
    workspaceId,
    search,
    states,
    limit,
    offset,
    at,
  }: Moment & {
    workspaceId: string;
    search: string;
    states: readonly WorkflowFilter[];
    limit: number;
    offset: number;
  },
): Promise<{ total: number; inUse: number; matching: number; workflows: WorkflowSummary[] }> {
  const own = and(eq(workflows.workspaceId, workspaceId), isNull(workflows.deletedAt));
  const matching = and(
    own,
    search === '' ? undefined : sql`${workflows.name} ilike ${`%${escapeLike(search)}%`}`,
    matchFilter(database, states),
  );
  const [[totals], matchingCount, found, lists, signals] = await Promise.all([
    database
      .select({ total: count(), inUse: count(workflows.enabledSince) })
      .from(workflows)
      .where(own),
    database.$count(workflows, matching),
    database
      .select({
        id: workflows.id,
        name: workflows.name,
        enabledSince: workflows.enabledSince,
        definition: workflowVersions.definition,
      })
      .from(workflows)
      .innerJoin(
        workflowVersions,
        and(
          eq(workflowVersions.workflowId, workflows.id),
          eq(workflowVersions.number, workflows.currentVersion),
        ),
      )
      .where(matching)
      .orderBy(desc(workflows.createdAt), desc(workflows.id))
      .limit(limit)
      .offset(offset),
    database
      .select({ id: sheets.id, name: sheets.name })
      .from(sheets)
      .where(and(eq(sheets.workspaceId, workspaceId), isNull(sheets.deletedAt))),
    listSignalNames(database, workspaceId),
  ]);
  const facts = await gatherFacts(database, found, { at });
  return {
    total: totals?.total ?? 0,
    inUse: totals?.inUse ?? 0,
    matching: matchingCount,
    workflows: found.map((workflow) => ({
      id: workflow.id,
      name: workflow.name,
      enabled: workflow.enabledSince !== null,
      startsWhen: describeStartsWhen(workflow.definition.start, { lists, signals }),
      state: describeState(workflow, facts),
      leadCount: facts.started.get(workflow.id)?.started ?? 0,
      creditMicros: facts.credits.get(workflow.id)?.micros ?? 0,
    })),
  };
}

export function matchReached(database: Pick<Database, 'select'>, { at }: Moment) {
  const isStopped = sql`exists ${database
    .select({ id: workflowEnrollments.id })
    .from(workflowEnrollments)
    .where(
      and(
        eq(workflowEnrollments.id, workflowStepResults.enrollmentId),
        eq(workflowEnrollments.status, 'stopped'),
      ),
    )}`;
  const isFailed = sql`(${workflowStepResults.status} = 'failed' and ${isStopped})`;
  const isThisMonth = gte(workflowStepResults.enteredAt, monthStart(at));
  return { isFailed, isReached: sql`(${isThisMonth} or ${isFailed})` };
}

async function countSteps(database: Reader, workflowId: string, moment: Moment) {
  const { isFailed, isReached } = matchReached(database, moment);
  const rows = await database
    .select({
      stepId: workflowStepResults.stepId,
      reached: count(),
      yes: countWhere(sql`${workflowStepResults.branch} = 'yes'`),
      no: countWhere(sql`${workflowStepResults.branch} = 'no'`),
      failed: countWhere(isFailed),
    })
    .from(workflowStepResults)
    .where(and(eq(workflowStepResults.workflowId, workflowId), isReached))
    .groupBy(workflowStepResults.stepId);
  return Object.fromEntries(rows.map(({ stepId, ...counts }) => [stepId, counts]));
}

function countEnrollments({ id }: Facts, { started, credits, finished, moving }: AllFacts) {
  const { started: startedCount, finished: finishedCount } = started.get(id) ?? noneStarted;
  return {
    started: startedCount,
    finished: finishedCount,
    creditMicros: credits.get(id)?.micros ?? 0,
    lastFinishedAt: toText(finished.get(id)?.at ?? null),
    nextWakeAt: toText(moving.get(id)?.nextWakeAt ?? null),
  };
}

export async function findWorkflowStatistics(
  database: Reader,
  workflow: Facts,
  moment: Moment,
): Promise<{ state: WorkflowState; statistics: WorkflowStatistics }> {
  const [facts, steps] = await Promise.all([
    gatherFacts(database, [workflow], moment),
    countSteps(database, workflow.id, moment),
  ]);
  return {
    state: describeState(workflow, facts),
    statistics: { ...countEnrollments(workflow, facts), steps },
  };
}
