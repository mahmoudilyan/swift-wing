import { findStep, leadFields } from '@swift-wing/shared';
import type { WorkflowFailures } from '@swift-wing/shared';
import { and, asc, count, desc, eq, inArray, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database, Transaction } from '../create-database.ts';
import {
  sheetColumns,
  sheetRows,
  sheets,
  workflowEnrollments,
  workflowLookups,
  workflowStepResults,
} from '../schema/index.ts';
import { matchReached, readFailureCode } from './automation-statistics.ts';
import { lockWorkflow } from './automation-versions.ts';
import type { WorkflowReference } from './automation-versions.ts';
import { findWorkflow } from './automations.ts';
import { isOneOf } from './id-lists.ts';

type StepReference = WorkflowReference & { stepId: string };
type Reader = Pick<Database, 'select' | '$count'>;

function matchFailed({ workflowId, stepId }: StepReference) {
  return and(
    eq(workflowStepResults.workflowId, workflowId),
    eq(workflowStepResults.stepId, stepId),
    eq(workflowStepResults.status, 'failed'),
    eq(workflowEnrollments.status, 'stopped'),
  );
}

function valueOf(field: (typeof leadFields)[number]) {
  return sql<string>`coalesce((select btrim(${sheetRows.values} ->> ${sheetColumns.key}::text)
    from ${sheetColumns}
    where ${sheetColumns.sheetId} = ${sheetRows.sheetId}
      and ${sheetColumns.field} = ${field} and ${sheetColumns.deletedAt} is null), '')`;
}

function listFailedLeads(
  database: Reader,
  { limit, offset, ...step }: StepReference & { limit: number; offset: number },
) {
  return database
    .select({
      enrollmentId: workflowEnrollments.id,
      sheetId: workflowEnrollments.sheetId,
      rowId: workflowEnrollments.rowId,
      name: valueOf('name'),
      company: sql<string>`coalesce(nullif(${valueOf('company')}, ''), ${valueOf('company_domain')})`,
      code: workflowStepResults.failureCode,
    })
    .from(workflowStepResults)
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .innerJoin(sheetRows, eq(sheetRows.id, workflowEnrollments.rowId))
    .where(matchFailed(step))
    .orderBy(asc(workflowStepResults.enteredAt), asc(workflowStepResults.id))
    .limit(limit)
    .offset(offset);
}

export async function findStepFailures(
  database: Reader,
  { at, limit, offset, ...step }: StepReference & { at: Date; limit: number; offset: number },
): Promise<WorkflowFailures | undefined> {
  if ((await findWorkflow(database, step)) === undefined) {
    return undefined;
  }
  const { isReached } = matchReached(database, { at });
  const [reasons, leads, reached] = await Promise.all([
    database
      .select({
        code: workflowStepResults.failureCode,
        detail: workflowStepResults.failureDetail,
        count: count(),
      })
      .from(workflowStepResults)
      .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
      .where(matchFailed(step))
      .groupBy(workflowStepResults.failureCode, workflowStepResults.failureDetail)
      .orderBy(desc(count()), asc(workflowStepResults.failureCode)),
    listFailedLeads(database, { ...step, limit, offset }),
    database.$count(
      workflowStepResults,
      and(
        eq(workflowStepResults.workflowId, step.workflowId),
        eq(workflowStepResults.stepId, step.stepId),
        isReached,
      ),
    ),
  ]);
  return {
    reached,
    failed: reasons.reduce((total, reason) => total + reason.count, 0),
    reasons: reasons.map(({ code, ...reason }) => ({ ...reason, code: readFailureCode(code) })),
    leads: leads.map(({ code, ...lead }) => ({ ...lead, code: readFailureCode(code) })),
  };
}

export type SendAgainResult =
  | { status: 'sent'; sent: number; skipped: number }
  | { status: 'not_found' | 'changed' | 'step_removed' };

async function lockFailed(transaction: Transaction, step: StepReference) {
  const other = alias(workflowEnrollments, 'other_enrollments');
  const onTheirWay = transaction
    .select({ id: other.id })
    .from(other)
    .where(
      and(
        eq(other.workflowId, workflowEnrollments.workflowId),
        eq(other.rowId, workflowEnrollments.rowId),
        inArray(other.status, ['queued', 'active']),
      ),
    );
  const found = await transaction
    .select({
      enrollmentId: workflowEnrollments.id,
      resultId: workflowStepResults.id,
      rowId: workflowEnrollments.rowId,
      canGo: sql`(${notExists(onTheirWay)} and ${sheets.deletedAt} is null
        and (${sheetRows.deletedAt} is null or exists (
          select 1 from ${workflowStepResults} as earlier
          where earlier.enrollment_id = ${workflowEnrollments.id}
            and earlier.outcome = 'taken_out')))`.mapWith(Boolean),
    })
    .from(workflowStepResults)
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .innerJoin(sheetRows, eq(sheetRows.id, workflowEnrollments.rowId))
    .innerJoin(sheets, eq(sheets.id, workflowEnrollments.sheetId))
    .where(matchFailed(step))
    .orderBy(asc(workflowEnrollments.id))
    .for('no key update', { of: [workflowEnrollments, workflowStepResults] });
  const newest = new Map(found.filter(({ canGo }) => canGo).map((item) => [item.rowId, item]));
  return { total: found.length, chosen: [...newest.values()] };
}

export function sendStepAgain(
  database: Database,
  { version, ...step }: StepReference & { version: number },
): Promise<SendAgainResult> {
  return database.transaction(async (transaction): Promise<SendAgainResult> => {
    const workflow = await lockWorkflow(transaction, step);
    if (workflow === undefined) {
      return { status: 'not_found' };
    }
    if (workflow.currentVersion !== version) {
      return { status: 'changed' };
    }
    if (findStep(workflow.definition, step.stepId) === undefined) {
      return { status: 'step_removed' };
    }
    const { total, chosen } = await lockFailed(transaction, step);
    const resultIds = chosen.map(({ resultId }) => resultId);
    await transaction
      .update(workflowStepResults)
      .set({
        status: 'open',
        attempt: sql`${workflowStepResults.attempt} + 1`,
        failureCode: null,
        failureDetail: null,
        finishedAt: null,
        digestId: null,
      })
      .where(isOneOf(workflowStepResults.id, resultIds));
    await transaction
      .delete(workflowLookups)
      .where(isOneOf(workflowLookups.stepResultId, resultIds));
    await transaction
      .update(workflowEnrollments)
      .set({
        status: 'queued',
        versionId: workflow.versionId,
        currentStepId: step.stepId,
        finishedAt: null,
        wakeAt: null,
      })
      .where(
        isOneOf(
          workflowEnrollments.id,
          chosen.map(({ enrollmentId }) => enrollmentId),
        ),
      );
    return { status: 'sent', sent: chosen.length, skipped: total - chosen.length };
  });
}
