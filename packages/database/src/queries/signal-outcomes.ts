import { findStep, readStepAction } from '@swift-wing/shared';
import type {
  SignalActionType,
  SignalOutcome,
  SignalResult,
  SignalState,
  WorkflowDefinition,
} from '@swift-wing/shared';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import {
  events,
  signalHits,
  workflowBatches,
  workflowEnrollments,
  workflowLookups,
  workflows,
  workflowStepResults,
  workflowVersions,
} from '../schema/index.ts';
import { readFailureCode } from './automation-statistics.ts';
import { isOneOf } from './id-lists.ts';

type Reader = Pick<Database, 'select'>;
type HitRow = typeof signalHits.$inferSelect;
type StepRow = Awaited<ReturnType<typeof listStepRows>>[number];

const ofHit = sql`from ${workflowBatches}
  inner join ${workflowEnrollments} on ${workflowEnrollments.batchId} = ${workflowBatches.id}
  left join ${workflowStepResults} on ${workflowStepResults.enrollmentId} = ${workflowEnrollments.id}
  where ${workflowBatches.eventId} = ${signalHits.eventId}`;

const didEventFail = sql`(select ${events.failedAt} is not null from ${events}
  where ${events.id} = ${signalHits.eventId} and ${events.deliveredAt} is null)`;

const leadsStarted = sql`(select sum(${workflowBatches.leadCount}) from ${workflowBatches}
  where ${workflowBatches.eventId} = ${signalHits.eventId})`;

export const hitState = sql<SignalState>`case
  when ${signalHits.wrongAt} is not null then 'wrong'
  when ${signalHits.holdReason} is not null then 'held'
  when ${signalHits.eventId} is null then 'watching'
  when ${didEventFail} then 'failed'
  when not ${didEventFail} then 'running'
  when exists (select 1 ${ofHit} and ${workflowEnrollments.status} in ('queued', 'active')) then 'running'
  when exists (select 1 ${ofHit} and ${workflowStepResults.status} = 'failed') then 'failed'
  when exists (select 1 ${ofHit} and (${workflowEnrollments.status} = 'finished'
    or ${workflowStepResults.status} = 'passed')) then 'done'
  when exists (select 1 ${ofHit}) then 'watching'
  when ${leadsStarted} = 0 then 'held'
  when ${leadsStarted} > 0 then 'done'
  else 'watching' end`;

function listStepRows(database: Reader, eventIds: readonly string[]) {
  return database
    .select({
      eventId: workflowBatches.eventId,
      enrollmentId: workflowEnrollments.id,
      rowId: workflowEnrollments.rowId,
      progress: workflowEnrollments.status,
      workflow: { id: workflows.id, name: workflows.name },
      definition: workflowVersions.definition,
      stepId: workflowStepResults.stepId,
      status: workflowStepResults.status,
      outcome: workflowStepResults.outcome,
      code: workflowStepResults.failureCode,
      detail: workflowStepResults.failureDetail,
      runId: workflowLookups.runId,
    })
    .from(workflowBatches)
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.batchId, workflowBatches.id))
    .innerJoin(workflows, eq(workflows.id, workflowEnrollments.workflowId))
    .innerJoin(workflowVersions, eq(workflowVersions.id, workflowEnrollments.versionId))
    .leftJoin(workflowStepResults, eq(workflowStepResults.enrollmentId, workflowEnrollments.id))
    .leftJoin(workflowLookups, eq(workflowLookups.stepResultId, workflowStepResults.id))
    .where(and(isNotNull(workflowBatches.eventId), isOneOf(workflowBatches.eventId, eventIds)))
    .orderBy(
      asc(workflowEnrollments.createdAt),
      asc(workflowEnrollments.id),
      asc(workflowStepResults.enteredAt),
      asc(workflowStepResults.id),
    );
}

const actionResults: Partial<Record<SignalActionType, Record<string, SignalResult>>> = {
  find_email: { found: 'email_found', already_had: 'had_email', not_found: 'no_email' },
  find_phone: { found: 'phone_found', already_had: 'had_phone', not_found: 'no_phone' },
  post_to_slack: { sent: 'posted_to_slack' },
  send_to_hubspot: { sent: 'sent_to_hubspot' },
  call_webhook: { sent: 'webhook_called' },
  add_to_audience: { added: 'added_to_audience', already_there: 'added_to_audience' },
};

function findAction(definition: WorkflowDefinition, stepId: string | null) {
  const step = findStep(definition, stepId ?? '');
  return step === undefined ? null : readStepAction(step);
}

export type HitStep = Omit<StepRow, 'code' | 'definition' | 'eventId' | 'outcome'> & {
  action: SignalActionType | null;
  result: SignalResult | null;
  code: ReturnType<typeof readFailureCode> | null;
};

function describeRow({ code, definition, eventId, outcome, ...row }: StepRow) {
  const action = findAction(definition, row.stepId);
  const results = row.status === 'passed' ? actionResults[action ?? 'start_workflow'] : undefined;
  const step: HitStep = {
    ...row,
    action,
    code: code === null ? null : readFailureCode(code),
    result: results?.[outcome ?? ''] ?? null,
  };
  return { eventId, step };
}

export async function listHitSteps(
  database: Reader,
  hits: readonly Pick<HitRow, 'eventId'>[],
): Promise<(eventId: string | null) => HitStep[]> {
  const eventIds = hits.flatMap(({ eventId }) => eventId ?? []);
  const rows = eventIds.length === 0 ? [] : await listStepRows(database, eventIds);
  const steps = Map.groupBy(rows.map(describeRow), ({ eventId }) => eventId);
  return (eventId) => (steps.get(eventId) ?? []).map(({ step }) => step);
}

export function isMoving({ progress }: Pick<HitStep, 'progress'>) {
  return progress === 'queued' || progress === 'active';
}

function findRunningAction(steps: readonly HitStep[]) {
  const entered = steps.filter((step) => step.progress === 'active' && step.stepId !== null);
  if (entered.length === 0) {
    return null;
  }
  const open = entered.find(({ action, status }) => status === 'open' && action !== null);
  return open?.action ?? 'start_workflow';
}

function describeFailed(steps: readonly HitStep[], results: SignalResult[]): SignalOutcome {
  const failed = steps.find(({ status }) => status === 'failed');
  return {
    state: 'failed',
    results,
    action: failed?.action ?? null,
    code: failed?.code ?? null,
    detail: failed?.detail ?? null,
  };
}

export function readOutcome(
  { holdReason, state }: Pick<HitRow, 'holdReason'> & { state: SignalState },
  steps: readonly HitStep[],
): SignalOutcome {
  const results = [...new Set(steps.flatMap(({ result }) => result ?? []))];
  switch (state) {
    case 'running':
      return { state, action: findRunningAction(steps), results };
    case 'done':
      return { state, results };
    case 'failed':
      return describeFailed(steps, results);
    case 'held':
      return { state, reason: holdReason ?? 'resting' };
    default:
      return { state };
  }
}
