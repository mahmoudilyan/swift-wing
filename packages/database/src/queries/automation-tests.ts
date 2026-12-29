import { findLeadName, findStep, lookupOutputFields, nextStep } from '@swift-wing/shared';
import type {
  LeadFacts,
  Platform,
  WorkflowDefinition,
  WorkflowStep,
  WorkflowTest,
  WorkflowTestOutcome,
} from '@swift-wing/shared';
import { and, asc, eq, isNull, lte, notInArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  attempts,
  lookups,
  runCells,
  runs,
  sheetRows,
  sheets,
  workflowRuns,
  workflowTests,
  workflowTestSteps,
} from '../schema/index.ts';
import { readWorkflowLeads } from './automation-leads.ts';
import type { WorkflowLead, WorkflowLeads } from './automation-leads.ts';
import { startTestLookup } from './automation-test-lookups.ts';
import { rehearse, withFoundValues } from './automation-rehearsal.ts';
import type { FoundValue, Rehearsed, TestAnswer, TestQuestion } from './automation-rehearsal.ts';
import { findWorkflow } from './automations.ts';
import { changeRunStatus, finishedStatuses } from './run-status.ts';
import type { RunReference } from './run-reference.ts';

const longestMs = 6 * 60_000;
const lookingUp = 'looking_up';

export type NewWorkflowTest = {
  workspaceId: string;
  userId: string;
  requestId: string;
  workflowId: string | null;
  definition: WorkflowDefinition;
  sheetId: string;
  rowId: string;
};
export type NewWorkflowTestResult =
  { status: 'created'; testId: string } | { status: 'already_running' | 'not_found' };

type Test = typeof workflowTests.$inferSelect;
type TestStep = {
  stepId: string;
  outcome: WorkflowTestOutcome | typeof lookingUp;
  branch: 'yes' | 'no' | null;
  decidedByRuleId: string | null;
  runId: string | null;
  value: string | null;
  isVerified: boolean;
  creditMicros: number;
};

async function findRequest(
  transaction: Transaction,
  { workspaceId, requestId }: NewWorkflowTest,
): Promise<NewWorkflowTestResult | undefined> {
  const [found] = await transaction
    .select({ testId: workflowTests.id })
    .from(workflowTests)
    .where(and(eq(workflowTests.workspaceId, workspaceId), eq(workflowTests.requestId, requestId)));
  return found && { status: 'created', ...found };
}

async function canBeTested(
  transaction: Transaction,
  { workspaceId, workflowId, sheetId, rowId }: NewWorkflowTest,
) {
  const [row] = await transaction
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .innerJoin(sheets, eq(sheets.id, sheetRows.sheetId))
    .where(
      and(
        eq(sheets.id, sheetId),
        eq(sheets.workspaceId, workspaceId),
        isNull(sheets.deletedAt),
        eq(sheetRows.id, rowId),
        isNull(sheetRows.deletedAt),
      ),
    );
  const isOwn =
    workflowId === null ||
    (await findWorkflow(transaction, { workspaceId, workflowId })) !== undefined;
  return row !== undefined && isOwn;
}

export function createWorkflowTest(
  database: Database,
  test: NewWorkflowTest,
): Promise<NewWorkflowTestResult> {
  return database.transaction(async (transaction): Promise<NewWorkflowTestResult> => {
    const known = await findRequest(transaction, test);
    if (known !== undefined) {
      return known;
    }
    if (!(await canBeTested(transaction, test))) {
      return { status: 'not_found' };
    }
    const [created] = await transaction
      .insert(workflowTests)
      .values(test)
      .onConflictDoNothing()
      .returning({ testId: workflowTests.id });
    return created === undefined
      ? ((await findRequest(transaction, test)) ?? { status: 'already_running' })
      : { status: 'created', ...created };
  });
}

function listTestSteps(
  database: Pick<Database, 'select'>,
  { id: testId, rowId }: Pick<Test, 'id' | 'rowId'>,
): Promise<TestStep[]> {
  const accepted = database
    .select({
      runId: attempts.runId,
      value: lookups.value,
      isVerified: sql<boolean>`${lookups.verification} is not distinct from 'verified'`.as(
        'is_verified',
      ),
    })
    .from(attempts)
    .innerJoin(lookups, eq(lookups.id, attempts.lookupId))
    .where(and(eq(attempts.rowId, rowId), eq(attempts.outcome, 'accepted')))
    .as('accepted');
  return database
    .select({
      stepId: workflowTestSteps.stepId,
      outcome: sql<TestStep['outcome']>`${workflowTestSteps.outcome}`,
      branch: workflowTestSteps.branch,
      decidedByRuleId: workflowTestSteps.decidedByRuleId,
      runId: workflowTestSteps.runId,
      value: accepted.value,
      isVerified: sql`coalesce(${accepted.isVerified}, false)`.mapWith(Boolean),
      creditMicros: sql`(select coalesce(sum(${lookups.costMicros}), 0) from ${lookups}
        where ${lookups.runId} = ${workflowTestSteps.runId})`.mapWith(Number),
    })
    .from(workflowTestSteps)
    .leftJoin(accepted, eq(accepted.runId, workflowTestSteps.runId))
    .where(eq(workflowTestSteps.testId, testId))
    .orderBy(asc(workflowTestSteps.ordinal));
}

async function lockTest(transaction: Transaction, testId: string) {
  const [test] = await transaction
    .select()
    .from(workflowTests)
    .where(and(eq(workflowTests.id, testId), eq(workflowTests.status, 'running')))
    .for('no key update');
  return test;
}

async function endRuns(transaction: Transaction, { id: testId, workspaceId }: Test) {
  const open = await transaction
    .select({ runId: runs.id, from: runs.status, revision: runs.revision })
    .from(runs)
    .innerJoin(workflowRuns, eq(workflowRuns.runId, runs.id))
    .where(
      and(
        eq(workflowRuns.testId, testId),
        notInArray(runs.status, [...finishedStatuses, 'ending']),
      ),
    )
    .orderBy(asc(runs.id))
    .for('update', { of: runs });
  const ended: RunReference[] = [];
  for (const { runId, ...run } of open) {
    if (await changeRunStatus(transaction, { workspaceId, runId, ...run, to: 'ending' })) {
      ended.push({ workspaceId, runId });
    }
  }
  return ended;
}

async function finishTest(
  transaction: Transaction,
  test: Test,
  { status, at }: { status: 'finished' | 'failed'; at: Date },
): Promise<TestMove> {
  await transaction
    .update(workflowTestSteps)
    .set({ outcome: 'lookup_failed' })
    .where(and(eq(workflowTestSteps.testId, test.id), eq(workflowTestSteps.outcome, lookingUp)));
  await transaction
    .update(workflowTests)
    .set({ status, finishedAt: at })
    .where(eq(workflowTests.id, test.id));
  return { kind: 'ended', endedRuns: await endRuns(transaction, test) };
}

export type TestMove =
  | { kind: 'ended'; endedRuns: RunReference[] }
  | { kind: 'wait'; run?: RunReference }
  | TestQuestion;

async function readAnswer(
  transaction: Transaction,
  { rowId }: Test,
  { runId, isVerified }: TestStep,
): Promise<WorkflowTestOutcome | undefined> {
  const [found] = await transaction
    .select({ status: runs.status, reason: runs.pauseReason, cell: runCells.status })
    .from(runs)
    .leftJoin(runCells, and(eq(runCells.runId, runs.id), eq(runCells.rowId, rowId)))
    .where(eq(runs.id, runId ?? ''));
  const answers: Partial<Record<string, WorkflowTestOutcome>> = {
    found: isVerified ? 'found_verified' : 'found',
    not_found: 'not_found',
    skipped: 'not_found',
    error: 'lookup_failed',
  };
  if (found === undefined) {
    return 'lookup_failed';
  }
  const answer = answers[found.cell ?? 'error'];
  if (answer !== undefined) {
    return answer;
  }
  if (found.status === 'paused') {
    return found.reason === 'workspace_allowance' ? 'no_credits' : 'lookup_failed';
  }
  return finishedStatuses.includes(found.status) ? 'lookup_failed' : undefined;
}

type TestOptions = {
  at: Date;
  platformsSetUp: readonly Platform[];
  answer?: TestAnswer;
};
type Rehearsal = TestOptions & {
  test: Test;
  lead: WorkflowLead;
  found: WorkflowLeads;
  steps: TestStep[];
};

const stopping: readonly string[] = [
  'lookup_failed',
  'no_credits',
  'no_input_column',
  'needs_email',
  'hubspot_not_ready',
] satisfies WorkflowTestOutcome[];

function readFoundValues({ steps, test }: Rehearsal): FoundValue[] {
  return steps.flatMap(({ stepId, outcome, value, isVerified }) => {
    const step = findStep(test.definition, stepId);
    const isFound = outcome === 'found' || outcome === 'found_verified';
    return step?.type === 'find' && isFound && value !== null
      ? [{ output: step.output, value, isVerified }]
      : [];
  });
}

async function saveTestStep(
  transaction: Transaction,
  rehearsal: Rehearsal,
  step: Pick<TestStep, 'stepId' | 'outcome'> & Partial<TestStep>,
) {
  const { stepId, outcome, branch = null, decidedByRuleId = null, runId = null } = step;
  await transaction.insert(workflowTestSteps).values({
    testId: rehearsal.test.id,
    ordinal: rehearsal.steps.length + 1,
    stepId,
    outcome,
    branch,
    decidedByRuleId,
    runId,
  });
  rehearsal.steps.push({
    ...{ stepId, outcome, branch, decidedByRuleId, runId },
    value: null,
    isVerified: false,
    creditMicros: 0,
  });
}

async function takeStep(
  transaction: Transaction,
  rehearsal: Rehearsal,
  { step, facts }: { step: WorkflowStep; facts: LeadFacts },
): Promise<Rehearsed | TestMove> {
  const { test } = rehearsal;
  const rehearsed = await rehearse(transaction, step, { ...rehearsal, facts });
  if (rehearsed !== undefined || step.type !== 'find') {
    return rehearsed ?? { outcome: 'not_sent' };
  }
  const started = await startTestLookup(transaction, { test, step });
  if (typeof started === 'string') {
    return { outcome: started };
  }
  if (started === undefined) {
    return { kind: 'wait' };
  }
  const { runId } = started;
  await saveTestStep(transaction, rehearsal, { stepId: step.id, outcome: lookingUp, runId });
  return { kind: 'wait', run: { workspaceId: test.workspaceId, runId } };
}

async function walkTest(transaction: Transaction, rehearsal: Rehearsal): Promise<TestMove> {
  const { test, lead, found, steps, at } = rehearsal;
  const facts = withFoundValues(lead.facts, readFoundValues(rehearsal), found.columns);
  for (;;) {
    const last = steps.at(-1);
    if (last !== undefined && stopping.includes(last.outcome)) {
      const status = last.outcome === 'no_credits' ? 'failed' : 'finished';
      return finishTest(transaction, test, { status, at });
    }
    const step =
      last === undefined
        ? test.definition.steps[0]
        : nextStep(test.definition, last.stepId, last.branch);
    if (step === undefined) {
      return finishTest(transaction, test, { status: 'finished', at });
    }
    const taken = await takeStep(transaction, rehearsal, { step, facts });
    if ('kind' in taken) {
      return taken;
    }
    await saveTestStep(transaction, rehearsal, { stepId: step.id, ...taken });
  }
}

export function moveWorkflowTest(
  database: Database,
  { testId, ...options }: TestOptions & { testId: string },
): Promise<TestMove> {
  const { at } = options;
  return database.transaction(async (transaction): Promise<TestMove> => {
    const test = await lockTest(transaction, testId);
    if (test === undefined) {
      return { kind: 'ended', endedRuns: [] };
    }
    const { workspaceId, sheetId, rowId } = test;
    const found = await readWorkflowLeads(transaction, { workspaceId, sheetId, rowIds: [rowId] });
    const lead = found?.leads[0];
    if (found === undefined || found.list.isDeleted || lead === undefined || lead.isDeleted) {
      return finishTest(transaction, test, { status: 'failed', at });
    }
    const steps = await listTestSteps(transaction, test);
    const last = steps.at(-1);
    if (last?.outcome === lookingUp) {
      const outcome = await readAnswer(transaction, test, last);
      if (outcome === undefined) {
        return { kind: 'wait' };
      }
      await transaction
        .update(workflowTestSteps)
        .set({ outcome })
        .where(
          and(eq(workflowTestSteps.testId, testId), eq(workflowTestSteps.stepId, last.stepId)),
        );
      last.outcome = outcome;
    }
    return walkTest(transaction, { ...options, test, lead, found, steps });
  });
}

export function stopWorkflowTest(
  database: Database,
  { testId, at }: { testId: string; at: Date },
): Promise<RunReference[]> {
  return database.transaction(async (transaction) => {
    const test = await lockTest(transaction, testId);
    const move = test && (await finishTest(transaction, test, { status: 'failed', at }));
    return move?.kind === 'ended' ? move.endedRuns : [];
  });
}

export async function stopOldWorkflowTests(
  database: Database,
  { at }: { at: Date },
): Promise<RunReference[]> {
  const old = await database
    .select({ testId: workflowTests.id })
    .from(workflowTests)
    .where(
      and(
        eq(workflowTests.status, 'running'),
        lte(workflowTests.createdAt, new Date(at.getTime() - longestMs)),
      ),
    );
  const ended: RunReference[] = [];
  for (const { testId } of old) {
    ended.push(...(await stopWorkflowTest(database, { testId, at })));
  }
  return ended;
}

function describeTestStep(
  { stepId, outcome, value, branch, decidedByRuleId, creditMicros }: TestStep,
  { definition }: Test,
  facts: LeadFacts | undefined,
): WorkflowTest['steps'][number][] {
  if (outcome === lookingUp) {
    return [];
  }
  const step = findStep(definition, stepId);
  const had = step?.type === 'find' ? facts?.fields[lookupOutputFields[step.output]] : undefined;
  return [
    {
      stepId,
      outcome,
      branch,
      decidedByRuleId,
      creditMicros,
      value: outcome === 'already_had' ? (had ?? value) : value,
    },
  ];
}

export async function findWorkflowTest(
  database: Pick<Database, 'select'>,
  { workspaceId, testId, at }: { workspaceId: string; testId: string; at: Date },
): Promise<WorkflowTest | undefined> {
  const [test] = await database
    .select()
    .from(workflowTests)
    .where(and(eq(workflowTests.id, testId), eq(workflowTests.workspaceId, workspaceId)));
  if (test === undefined) {
    return undefined;
  }
  const { sheetId, rowId, status, createdAt, finishedAt } = test;
  const found = await readWorkflowLeads(database, { workspaceId, sheetId, rowIds: [rowId] });
  const facts = found?.leads[0]?.facts;
  const steps = await listTestSteps(database, test);
  return {
    id: testId,
    status,
    lead: { name: facts?.fields.name ?? '', company: findLeadName({ ...facts?.fields, name: '' }) },
    milliseconds: Math.max(0, (finishedAt ?? at).getTime() - createdAt.getTime()),
    creditMicros: steps.reduce((total, step) => total + step.creditMicros, 0),
    steps: steps.flatMap((step) => describeTestStep(step, test, facts)),
  };
}
