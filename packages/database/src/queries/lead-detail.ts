import { nameSource } from '@swift-wing/enrichment';
import type { Lead, LeadCell, LeadDetail, LeadLookup } from '@swift-wing/shared';
import { and, desc, eq, isNotNull, or, sql } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { attempts, enrichedCells, lookups, runCells, runs, sheetRows } from '../schema/index.ts';
import { doNotContactReason } from './cells.ts';
import { listLiveColumns, liveRowsOf } from './lead-filters.ts';
import type { LiveColumn, SheetReference } from './lead-filters.ts';
import { listLeadsById } from './list-rows.ts';

type LeadReference = SheetReference & { rowId: string };

const inputLabels = [
  ['name', 'Name'],
  ['company', 'Company'],
  ['domain', 'Company domain'],
  ['linkedin_url', 'LinkedIn URL'],
  ['country', 'Country'],
  ['instagram', 'Instagram'],
  ['tiktok', 'TikTok'],
] as const;

const activeStatuses: readonly LeadCell['status'][] = ['queued', 'looking_up', 'trying_again'];

function listRowRuns(database: Database, rowId: string) {
  return database
    .select({ runId: runCells.runId, columnId: runs.columnId, inputs: runCells.inputs })
    .from(runCells)
    .innerJoin(runs, eq(runs.id, runCells.runId))
    .where(and(eq(runCells.rowId, rowId), eq(runs.kind, 'full')))
    .orderBy(desc(runs.createdAt), desc(runs.id));
}

function listRowAnswers(database: Database, rowId: string) {
  return database
    .select({
      runId: attempts.runId,
      outcome: attempts.outcome,
      reason: attempts.reason,
      value: lookups.value,
      endpointId: lookups.endpointId,
      verification: lookups.verification,
      isCurrent: sql`${attempts.pass} = ${runCells.pass}`.mapWith(Boolean),
    })
    .from(attempts)
    .innerJoin(
      runCells,
      and(eq(runCells.runId, attempts.runId), eq(runCells.rowId, attempts.rowId)),
    )
    .leftJoin(lookups, eq(lookups.id, attempts.lookupId))
    .where(
      and(
        eq(attempts.rowId, rowId),
        isNotNull(attempts.outcome),
        or(isNotNull(attempts.lookupId), eq(attempts.outcome, 'opted_out')),
      ),
    )
    .orderBy(desc(attempts.pass), attempts.position);
}

function listRunCosts(database: Database, rowId: string) {
  return database
    .select({
      runId: lookups.runId,
      costMicros: sql`sum(${lookups.costMicros})`.mapWith(Number),
      milliseconds:
        sql`coalesce(round(sum(extract(epoch from ${lookups.finishedAt} - ${lookups.sentAt}) * 1000)), 0)`.mapWith(
          Number,
        ),
    })
    .from(lookups)
    .where(and(eq(lookups.ownerRowId, rowId), isNotNull(lookups.costMicros)))
    .groupBy(lookups.runId);
}

function listResults(database: Database, rowId: string) {
  return database
    .select({
      columnId: enrichedCells.columnId,
      status: enrichedCells.status,
      valueRunId: enrichedCells.valueRunId,
      editedAt: enrichedCells.editedAt,
    })
    .from(enrichedCells)
    .where(eq(enrichedCells.rowId, rowId));
}

async function readRowHistory(database: Database, rowId: string) {
  const [rowRuns, answers, costs, results] = await Promise.all([
    listRowRuns(database, rowId),
    listRowAnswers(database, rowId),
    listRunCosts(database, rowId),
    listResults(database, rowId),
  ]);
  return { answers, costs, results, rowRuns };
}

type RowHistory = Awaited<ReturnType<typeof readRowHistory>>;

function describeInputs(inputs: Record<string, string> | null) {
  return inputLabels.flatMap(([name, label]) => {
    const value = inputs?.[name];
    return value === undefined ? [] : [{ label, value }];
  });
}

function describeOptedOut({ reason }: Pick<RowHistory['answers'][number], 'reason'>) {
  return reason === doNotContactReason ? 'do_not_contact' : 'opted_out';
}

function describeAnswers(
  answers: RowHistory['answers'],
): Pick<LeadLookup, 'value' | 'verification' | 'source' | 'note'> {
  const accepted = answers.find(({ outcome }) => outcome === 'accepted');
  const optedOut = answers.find(({ isCurrent, outcome }) => isCurrent && outcome === 'opted_out');
  return {
    value: accepted?.value ?? null,
    verification: accepted?.verification ?? null,
    source: nameSource(accepted?.endpointId ?? null),
    note: optedOut === undefined ? null : describeOptedOut(optedOut),
  };
}

function findShownRun(
  { results, rowRuns }: RowHistory,
  { cell, columnId }: { cell: LeadCell | undefined; columnId: string },
) {
  const ofColumn = rowRuns.filter((run) => run.columnId === columnId);
  const hasAnswer = cell?.status === 'found' && !cell.isTyped;
  if (!hasAnswer) {
    return ofColumn.at(0);
  }
  const result = results.find((candidate) => candidate.columnId === columnId);
  return ofColumn.find(({ runId }) => runId === result?.valueRunId);
}

function describeSpending(
  { costs }: RowHistory,
  answers: RowHistory['answers'],
  runId: string | undefined,
): Pick<LeadLookup, 'milliseconds' | 'costMicros'> {
  const spent = costs.find((cost) => cost.runId === runId);
  if (spent !== undefined) {
    return { milliseconds: spent.milliseconds, costMicros: spent.costMicros };
  }
  return { milliseconds: null, costMicros: answers.length > 0 ? 0 : null };
}

function hasFailedSince({ results }: RowHistory, cell: LeadCell | undefined, columnId: string) {
  const result = results.find((candidate) => candidate.columnId === columnId);
  return cell?.status === 'found' && result?.status === 'error' && result.editedAt === null;
}

function describeLookup(history: RowHistory, lead: Lead, { id, key }: LiveColumn): LeadLookup {
  const cell = lead.cells[String(key)];
  const run = findShownRun(history, { cell, columnId: id });
  const answers = history.answers.filter(({ runId }) => runId === run?.runId);
  const isActive = activeStatuses.some((status) => status === cell?.status);
  return {
    columnId: id,
    ...describeAnswers(isActive ? [] : answers),
    lastFailed: hasFailedSince(history, cell, id),
    inputs: describeInputs(run?.inputs ?? null),
    ...describeSpending(history, answers, run?.runId),
  };
}

export async function findLead(
  database: Database,
  { rowId, ...reference }: LeadReference,
): Promise<LeadDetail | undefined> {
  const [lead] = await listLeadsById(database, { ...reference, rowIds: [rowId] });
  if (lead === undefined) {
    return undefined;
  }
  const [columns, leadCount, history] = await Promise.all([
    listLiveColumns(database, reference.sheetId),
    database.$count(sheetRows, liveRowsOf(reference.sheetId)),
    readRowHistory(database, rowId),
  ]);
  return {
    lead,
    leadCount,
    lookups: columns
      .filter(({ kind }) => kind === 'waterfall')
      .map((column) => describeLookup(history, lead, column)),
  };
}
