import { formatCredits } from '@swift-wing/shared';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import {
  attempts,
  lookups,
  runCells,
  runs,
  sheetRows,
  sheets,
  waterfallVersions,
  workflowRuns,
} from '../schema/index.ts';
import { findCredits } from './credits.ts';
import { recordEvents } from './events.ts';
import type { EventCause, NewEvent } from './events.ts';
import { recordNotice } from './notices.ts';
import type { NewNotice } from './notices.ts';
import { isServicePause } from './service-pauses.ts';
import type { RunStatusChange } from './run-status.ts';
import { usageMonth } from './usage.ts';

type SavedCell = { runId: string; rowId: string; status: string };

function readCause(run: {
  workflowId: string | null;
  stepId: string | null;
  depth: number | null;
}): { cause: EventCause } | undefined {
  const { depth, stepId, workflowId } = run;
  return workflowId === null || stepId === null || depth === null
    ? undefined
    : { cause: { workflowId, stepId, depth } };
}

export async function recordCellEvent(
  transaction: Transaction,
  { runId, rowId, status }: SavedCell,
): Promise<void> {
  if (status !== 'found' && status !== 'not_found') {
    return;
  }
  const accepted = and(
    eq(attempts.runId, runCells.runId),
    eq(attempts.rowId, runCells.rowId),
    eq(attempts.pass, runCells.pass),
    eq(attempts.outcome, 'accepted'),
  );
  const [cell] = await transaction
    .select({
      workspaceId: sheets.workspaceId,
      sheetId: runs.sheetId,
      output: waterfallVersions.output,
      verification: lookups.verification,
      workflowId: workflowRuns.workflowId,
      stepId: workflowRuns.stepId,
      depth: workflowRuns.depth,
    })
    .from(runCells)
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .innerJoin(waterfallVersions, eq(waterfallVersions.id, runs.versionId))
    .innerJoin(
      sheetRows,
      and(eq(sheetRows.id, runCells.rowId), sql`${sheetRows.deletedAt} is null`),
    )
    .leftJoin(workflowRuns, eq(workflowRuns.runId, runs.id))
    .leftJoin(attempts, accepted)
    .leftJoin(lookups, and(eq(lookups.id, attempts.lookupId), isNotNull(attempts.lookupId)))
    .where(and(eq(runCells.runId, runId), eq(runCells.rowId, rowId)))
    .limit(1);
  if (cell === undefined) {
    return;
  }
  const { output, sheetId, verification, workspaceId } = cell;
  const shared = { workspaceId, sheetId, rowIds: [rowId], output, runId, ...readCause(cell) };
  const event: NewEvent =
    status === 'found'
      ? { ...shared, kind: 'value_found', verification }
      : { ...shared, kind: 'lookup_found_nothing' };
  await recordEvents(transaction, [event]);
}

async function findNoticeFacts(
  transaction: Transaction,
  { runId, workspaceId }: Pick<RunStatusChange, 'runId' | 'workspaceId'>,
) {
  const countOf = (...statuses: readonly string[]) =>
    sql`(select count(*) from ${runCells} where ${runCells.runId} = ${runId}
      and ${runCells.status}::text = any(${sql.param(statuses)}::text[]))`.mapWith(Number);
  const [facts] = await transaction
    .select({
      kind: runs.kind,
      columnName: runs.columnName,
      sheetName: sheets.name,
      spentMicros: runs.spentMicros,
      limitMicros: runs.spendingLimitMicros,
      isFromWorkflow: sql`${workflowRuns.runId} is not null`.mapWith(Boolean),
      found: countOf('found'),
      noMatch: countOf('not_found'),
      failed: countOf('error'),
      done: countOf('found', 'not_found', 'error', 'skipped'),
      total: countOf('found', 'not_found', 'error', 'skipped', 'queued', 'running'),
    })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .leftJoin(workflowRuns, eq(workflowRuns.runId, runs.id))
    .where(and(eq(runs.id, runId), eq(sheets.workspaceId, workspaceId)));
  return facts;
}

type NoticeFacts = NonNullable<Awaited<ReturnType<typeof findNoticeFacts>>>;
type NoticeText = Pick<NewNotice, 'subject' | 'text'>;

const wholeNumber = new Intl.NumberFormat('en-US');

function describeFinish(facts: NoticeFacts): NoticeText {
  const { columnName, failed, found, noMatch, sheetName, spentMicros } = facts;
  const [foundCount, noMatchCount, failedCount] = [found, noMatch, failed].map((count) =>
    wholeNumber.format(count),
  );
  return {
    subject: `${columnName} finished for ${sheetName}`,
    text: `${String(foundCount)} found, ${String(noMatchCount)} no match, ${String(failedCount)} failed. ${formatCredits(spentMicros)} used.`,
  };
}

function describeRenewal(month: string) {
  const start = new Date(`${month}T00:00:00Z`);
  start.setUTCMonth(start.getUTCMonth() + 1);
  const name = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(start);
  return `1 ${name}`;
}

function describeLimitPause({ columnName, done, limitMicros, total }: NoticeFacts): NoticeText {
  const limit = formatCredits(limitMicros ?? 0).replace(/ credits?$/, '');
  return {
    subject: `${columnName} paused at your ${limit} credit limit`,
    text: `${wholeNumber.format(done)} of ${wholeNumber.format(total)} leads are done. Raise the limit to carry on.`,
  };
}

function describeServicePause({ columnName }: NoticeFacts): NoticeText {
  return {
    subject: `${columnName} paused because of a problem on our side`,
    text: 'Nothing more is being spent. It resumes by itself.',
  };
}

async function describeOutOfCredits(transaction: Transaction, workspaceId: string) {
  const month = usageMonth(new Date());
  const credits = await findCredits(transaction, { workspaceId, month });
  return {
    key: `credits-out:${month}:${String(credits?.allowanceMicros ?? 0)}`,
    subject: 'No credits left this month',
    text: `Runs and workflows wait. They carry on by themselves after you get more credits, or on ${describeRenewal(month)}.`,
  };
}

function describeChange(transaction: Transaction, change: RunStatusChange, facts: NoticeFacts) {
  const { runId, to } = change;
  const key = `run:${runId}:${String(change.revision + 1)}`;
  if (to !== 'paused') {
    return { key, ...describeFinish(facts) };
  }
  if (isServicePause(change.pauseReason)) {
    return { key: `run:${runId}:our-side`, ...describeServicePause(facts) };
  }
  return change.pauseReason === 'workspace_allowance'
    ? describeOutOfCredits(transaction, change.workspaceId)
    : { key, ...describeLimitPause(facts) };
}

export async function recordRunNotice(
  transaction: Transaction,
  change: RunStatusChange,
): Promise<void> {
  const { runId, to, workspaceId } = change;
  if (to !== 'finished' && to !== 'paused') {
    return;
  }
  const facts = await findNoticeFacts(transaction, change);
  if (facts?.kind !== 'full' || (to === 'finished' && facts.isFromWorkflow)) {
    return;
  }
  await recordNotice(transaction, {
    workspaceId,
    path: `/runs/${runId}`,
    kind: to === 'paused' ? 'run_paused' : 'run_finished',
    ...(await describeChange(transaction, change, facts)),
  });
}
