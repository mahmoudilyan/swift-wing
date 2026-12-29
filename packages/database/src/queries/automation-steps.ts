import {
  asksHubspot,
  decideBranch,
  describeFailure,
  describeStep,
  findStep,
  findWaitEnd,
  lookupOutputFields,
  nextStep,
} from '@swift-wing/shared';
import type {
  Platform,
  WorkflowBranch,
  WorkflowDefinition,
  WorkflowFailureCode,
  WorkflowFailureDetail,
  WorkflowStep,
} from '@swift-wing/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  runCells,
  runs,
  workflowBatches,
  workflowEnrollments,
  workflowLookups,
  workflowStepResults,
  workflows,
  workflowVersions,
} from '../schema/index.ts';
import { addAudienceMember } from './audience-additions.ts';
import { joinDigest } from './automation-digests.ts';
import { readWorkflowLeads } from './automation-leads.ts';
import type { WorkflowLead, WorkflowLeads } from './automation-leads.ts';
import { readDataSource } from './data-source.ts';
import { findDestination } from './connections.ts';
import { isDoNotContact } from './do-not-contact.ts';
import { addLeadToList, removeLeadFromList } from './move-lead.ts';
import { recordNotice } from './notices.ts';
import { finishedStatuses } from './run-status.ts';

type StepOf<Type extends WorkflowStep['type']> = Extract<WorkflowStep, { type: Type }>;
type StepResult = typeof workflowStepResults.$inferSelect;
type Enrollment = typeof workflowEnrollments.$inferSelect;

export type StepOptions = { at: Date; platformsSetUp: readonly Platform[] };

export type OpenedStep =
  | { kind: 'ended' }
  | { kind: 'wait'; waitMs: number; digestId?: string }
  | { kind: 'send'; stepResultId: string };

export type Verdict =
  | { kind: 'pass'; outcome: string; branch?: WorkflowBranch }
  | { kind: 'fail'; code: WorkflowFailureCode; detail?: WorkflowFailureDetail };

type Decision =
  | Verdict
  | { kind: 'wait'; until: Date; outcome?: 'waiting'; digestId?: string }
  | { kind: 'send' };

type Visit = StepOptions & {
  enrollment: Enrollment;
  definition: WorkflowDefinition;
  depth: number;
  result: StepResult;
  lead: WorkflowLead;
};

const hourMs = 60 * 60_000;
const lookupWaitMs = hourMs;
const sendWaitMs = 25 * hourMs;

function pass(outcome: string): Verdict {
  return { kind: 'pass', outcome };
}

function fail(code: WorkflowFailureCode, detail?: WorkflowFailureDetail): Verdict {
  return { kind: 'fail', code, ...(detail === undefined ? {} : { detail }) };
}

function waitFor(at: Date, milliseconds: number) {
  return { kind: 'wait', until: new Date(at.getTime() + milliseconds) } as const;
}

export async function lockEnrollment(transaction: Transaction, enrollmentId: string) {
  const [enrollment] = await transaction
    .select()
    .from(workflowEnrollments)
    .where(eq(workflowEnrollments.id, enrollmentId))
    .for('no key update');
  return enrollment;
}

async function readFacts(transaction: Transaction, { batchId, versionId }: Enrollment) {
  const [facts] = await transaction
    .select({
      definition: workflowVersions.definition,
      depth: workflowBatches.depth,
    })
    .from(workflowVersions)
    .innerJoin(workflowBatches, eq(workflowBatches.id, batchId))
    .where(eq(workflowVersions.id, versionId));
  if (facts === undefined) {
    throw new Error('The version of an enrollment is missing');
  }
  return facts;
}

async function enterStep(
  transaction: Transaction,
  { id: enrollmentId, workflowId }: Enrollment,
  { stepId, at }: { stepId: string; at: Date },
): Promise<StepResult> {
  const ofStep = and(
    eq(workflowStepResults.enrollmentId, enrollmentId),
    eq(workflowStepResults.stepId, stepId),
  );
  const [existing] = await transaction
    .select()
    .from(workflowStepResults)
    .where(ofStep)
    .for('no key update');
  if (existing !== undefined) {
    return existing;
  }
  const [entered] = await transaction
    .insert(workflowStepResults)
    .values({ enrollmentId, workflowId, stepId, enteredAt: at })
    .returning();
  if (entered === undefined) {
    throw new Error('The step was not entered');
  }
  return entered;
}

export async function wasTakenOut(
  transaction: Transaction,
  { id, sheetId }: Pick<Enrollment, 'id' | 'sheetId'>,
  definition: WorkflowDefinition,
) {
  const taken = await transaction
    .select({ stepId: workflowStepResults.stepId })
    .from(workflowStepResults)
    .where(
      and(eq(workflowStepResults.enrollmentId, id), eq(workflowStepResults.outcome, 'taken_out')),
    );
  return taken.some(({ stepId }) => {
    const step = findStep(definition, stepId);
    return step?.type === 'change_list' && step.sheetId === sheetId;
  });
}

export async function readEnrolledLead(
  transaction: Transaction,
  enrollment: Enrollment,
  definition: WorkflowDefinition,
): Promise<{ lead: WorkflowLead; found: WorkflowLeads } | undefined> {
  const { workspaceId, sheetId, rowId } = enrollment;
  const found = await readWorkflowLeads(transaction, { workspaceId, sheetId, rowIds: [rowId] });
  const lead = found?.leads[0];
  if (found === undefined || lead === undefined) {
    return undefined;
  }
  const isGone = lead.isDeleted || found.list.isDeleted;
  return isGone && !(await wasTakenOut(transaction, enrollment, definition))
    ? undefined
    : { lead, found };
}

async function endEnrollment(
  transaction: Transaction,
  {
    enrollmentId,
    status,
    at,
  }: { enrollmentId: string; status: 'finished' | 'stopped' | 'cancelled'; at: Date },
) {
  await transaction
    .update(workflowEnrollments)
    .set({ status, finishedAt: at, wakeAt: null })
    .where(eq(workflowEnrollments.id, enrollmentId));
}

export async function findFailedStatus(
  transaction: Transaction,
  { workflowId, stepId }: { workflowId: string; stepId: string },
): Promise<'stopped' | 'cancelled'> {
  const [current] = await transaction
    .select({ definition: workflowVersions.definition })
    .from(workflows)
    .innerJoin(
      workflowVersions,
      and(
        eq(workflowVersions.workflowId, workflows.id),
        eq(workflowVersions.number, workflows.currentVersion),
      ),
    )
    .where(eq(workflows.id, workflowId));
  const isReachable = current !== undefined && findStep(current.definition, stepId) !== undefined;
  return isReachable ? 'stopped' : 'cancelled';
}

export async function noteFailure(
  transaction: Transaction,
  {
    workflowId,
    workspaceId,
    step,
    code,
    detail,
    at,
  }: {
    workflowId: string;
    workspaceId: string;
    step: WorkflowStep;
    code: WorkflowFailureCode;
    detail: WorkflowFailureDetail | null;
    at: Date;
  },
) {
  if ((await findFailedStatus(transaction, { workflowId, stepId: step.id })) === 'cancelled') {
    return;
  }
  const [known] = await transaction
    .select({ id: workflowStepResults.id })
    .from(workflowStepResults)
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .where(
      and(
        eq(workflowStepResults.workflowId, workflowId),
        eq(workflowStepResults.stepId, step.id),
        eq(workflowStepResults.status, 'failed'),
        eq(workflowStepResults.failureCode, code),
        eq(workflowEnrollments.status, 'stopped'),
      ),
    )
    .limit(1);
  const [workflow] = await transaction
    .select({ name: workflows.name })
    .from(workflows)
    .where(and(eq(workflows.id, workflowId), isNull(workflows.deletedAt)));
  if (known !== undefined || workflow === undefined) {
    return;
  }
  const { heading } = describeFailure({ code, detail, step });
  await recordNotice(transaction, {
    workspaceId,
    kind: 'failure',
    key: `workflow:${workflowId}:${at.toISOString().slice(0, 10)}`,
    subject: `Leads stopped in ${workflow.name}`,
    text: `${heading}. Leads stop at the step "${describeStep(step, { lists: [] }).name}". Fix it, then send them again.`,
    path: `/workflows/${workflowId}?step=${step.id}`,
  });
}

export async function closeStep(
  transaction: Transaction,
  {
    enrollment,
    definition,
    step,
    resultId,
    verdict,
    at,
  }: {
    enrollment: Pick<Enrollment, 'id' | 'workflowId' | 'workspaceId'>;
    definition: WorkflowDefinition;
    step: WorkflowStep;
    resultId: string;
    verdict: Verdict;
    at: Date;
  },
): Promise<WorkflowStep | undefined> {
  const { id: enrollmentId, workflowId, workspaceId } = enrollment;
  if (verdict.kind === 'fail') {
    const { code, detail = null } = verdict;
    await noteFailure(transaction, { workflowId, workspaceId, step, code, detail, at });
    await transaction
      .update(workflowStepResults)
      .set({
        status: 'failed',
        failureCode: code,
        failureDetail: detail,
        outcome: null,
        finishedAt: at,
      })
      .where(eq(workflowStepResults.id, resultId));
    const status = await findFailedStatus(transaction, { workflowId, stepId: step.id });
    await endEnrollment(transaction, { enrollmentId, status, at });
    return undefined;
  }
  const { outcome, branch = null } = verdict;
  await transaction
    .update(workflowStepResults)
    .set({ status: 'passed', outcome, branch, finishedAt: at })
    .where(eq(workflowStepResults.id, resultId));
  const next = nextStep(definition, step.id, branch);
  if (next === undefined) {
    await endEnrollment(transaction, { enrollmentId, status: 'finished', at });
    return undefined;
  }
  await transaction
    .update(workflowEnrollments)
    .set({ currentStepId: next.id })
    .where(eq(workflowEnrollments.id, enrollmentId));
  return next;
}

async function readLookup(transaction: Transaction, resultId: string) {
  const [lookup] = await transaction
    .select({
      runId: workflowLookups.runId,
      runStatus: runs.status,
      cellStatus: runCells.status,
    })
    .from(workflowLookups)
    .leftJoin(runs, eq(runs.id, workflowLookups.runId))
    .leftJoin(
      runCells,
      and(eq(runCells.runId, workflowLookups.runId), eq(runCells.rowId, workflowLookups.rowId)),
    )
    .where(eq(workflowLookups.stepResultId, resultId));
  return lookup;
}

type Lookup = NonNullable<Awaited<ReturnType<typeof readLookup>>>;

function readAnswer({ runId, runStatus, cellStatus }: Lookup): Verdict | undefined {
  switch (cellStatus) {
    case 'found':
      return pass('found');
    case 'not_found':
    case 'skipped':
      return pass('not_found');
    case 'error':
      return fail('lookup_failed');
    default: {
      const isOver = runStatus !== null && finishedStatuses.includes(runStatus);
      return runId !== null && isOver ? fail('lookup_ended') : undefined;
    }
  }
}

async function lookUp(
  transaction: Transaction,
  step: StepOf<'find'>,
  visit: Visit,
): Promise<Decision> {
  const { at, enrollment, lead, result } = visit;
  const lookup = await readLookup(transaction, result.id);
  if (lookup !== undefined) {
    return readAnswer(lookup) ?? waitFor(at, lookupWaitMs);
  }
  if (step.skipWhenFilled && lead.facts.fields[lookupOutputFields[step.output]] !== undefined) {
    return pass('already_had');
  }
  const source = await readDataSource(transaction);
  if (source === null || source.mode === 'off') {
    return fail('not_set_up');
  }
  const { sheetId, rowId } = enrollment;
  await transaction.insert(workflowLookups).values({
    stepResultId: result.id,
    sheetId,
    rowId,
    output: step.output,
    createdAt: at,
  });
  return waitFor(at, lookupWaitMs);
}

async function changeList(
  transaction: Transaction,
  { action, id, sheetId: targetSheetId }: StepOf<'change_list'>,
  { depth, enrollment: { workspaceId, workflowId, sheetId, rowId } }: Visit,
): Promise<Decision> {
  if (targetSheetId === null) {
    return fail('list_deleted');
  }
  const cause = { workflowId, stepId: id, depth };
  const move = { workspaceId, sheetId, rowId, targetSheetId, cause };
  const outcome =
    action === 'add'
      ? await addLeadToList(transaction, move)
      : await removeLeadFromList(transaction, move);
  return outcome === 'list_deleted' || outcome === 'live_list' || outcome === 'list_full'
    ? fail(outcome)
    : pass(outcome);
}

export async function findHeldBack(
  transaction: Pick<Database, 'select'>,
  { workspaceId, lead }: { workspaceId: string; lead: WorkflowLead },
): Promise<'sample' | 'do_not_contact' | undefined> {
  if ((await readDataSource(transaction))?.dataKind === 'sample') {
    return 'sample';
  }
  return (await isDoNotContact(transaction, { workspaceId, leadKeys: lead.keys }))
    ? 'do_not_contact'
    : undefined;
}

export async function findAccountFailure(
  transaction: Pick<Database, 'select'>,
  request: { workspaceId: string; platform: Platform; platformsSetUp: readonly Platform[] },
): Promise<WorkflowFailureCode | undefined> {
  const { state } = await findDestination(transaction, request);
  return state === 'connected' ? undefined : state;
}

async function joinAudience(
  transaction: Transaction,
  { audienceId }: StepOf<'add_to_audience'>,
  { enrollment: { workspaceId, workflowId, rowId }, lead }: Visit,
): Promise<Decision> {
  const heldBack = await findHeldBack(transaction, { workspaceId, lead });
  if (heldBack !== undefined) {
    return pass(heldBack);
  }
  if (audienceId === null) {
    return fail('audience_deleted');
  }
  const addition = { workspaceId, audienceId, rowId, workflowId };
  const outcome = await addAudienceMember(transaction, addition);
  return outcome === 'audience_deleted' ? fail(outcome) : pass(outcome);
}

async function gather(
  transaction: Transaction,
  step: StepOf<'post_to_slack'>,
  { at, enrollment, lead, platformsSetUp, result }: Visit,
): Promise<Decision> {
  const { workspaceId, workflowId, versionId } = enrollment;
  const heldBack = await findHeldBack(transaction, { workspaceId, lead });
  if (heldBack !== undefined) {
    return pass(heldBack);
  }
  const problem = await findAccountFailure(transaction, {
    workspaceId,
    platformsSetUp,
    platform: 'slack',
  });
  if (problem !== undefined) {
    return fail(problem);
  }
  const digestId =
    result.digestId ??
    (await joinDigest(transaction, {
      workflowId,
      versionId,
      stepId: step.id,
      resultId: result.id,
      at,
    }));
  return { ...waitFor(at, hourMs), digestId };
}

async function decide(
  transaction: Transaction,
  step: WorkflowStep,
  visit: Visit,
): Promise<Decision> {
  const { at, definition, lead, result } = visit;
  switch (step.type) {
    case 'if_else':
      return asksHubspot(step)
        ? { kind: 'send' }
        : { kind: 'pass', outcome: 'decided', branch: decideBranch(step, lead.facts).branch };
    case 'wait': {
      const until = findWaitEnd(step.until, result.enteredAt, definition.timeZone);
      return until <= at ? pass('waited') : { kind: 'wait', until, outcome: 'waiting' };
    }
    case 'find':
      return lookUp(transaction, step, visit);
    case 'change_list':
      return changeList(transaction, step, visit);
    case 'add_to_audience':
      return joinAudience(transaction, step, visit);
    case 'post_to_slack':
      return step.each === 'group' ? gather(transaction, step, visit) : { kind: 'send' };
    default:
      return { kind: 'send' };
  }
}

async function pause(
  transaction: Transaction,
  { enrollment, result, at }: Visit,
  decision: Extract<Decision, { kind: 'wait' | 'send' }>,
): Promise<OpenedStep> {
  const isSend = decision.kind === 'send';
  const wakeAt = isSend ? new Date(at.getTime() + sendWaitMs) : decision.until;
  await transaction
    .update(workflowEnrollments)
    .set({ wakeAt })
    .where(eq(workflowEnrollments.id, enrollment.id));
  if (isSend) {
    return { kind: 'send', stepResultId: result.id };
  }
  if (decision.outcome !== undefined && result.outcome !== decision.outcome) {
    await transaction
      .update(workflowStepResults)
      .set({ outcome: decision.outcome })
      .where(eq(workflowStepResults.id, result.id));
  }
  return {
    kind: 'wait',
    waitMs: wakeAt.getTime() - at.getTime(),
    ...(decision.digestId === undefined ? {} : { digestId: decision.digestId }),
  };
}

async function walk(
  transaction: Transaction,
  enrollment: Enrollment,
  options: StepOptions,
): Promise<OpenedStep> {
  const { definition, depth } = await readFacts(transaction, enrollment);
  let step = findStep(definition, enrollment.currentStepId ?? '');
  if (step === undefined) {
    await endEnrollment(transaction, {
      enrollmentId: enrollment.id,
      status: 'finished',
      at: options.at,
    });
  }
  while (step !== undefined) {
    const read = await readEnrolledLead(transaction, enrollment, definition);
    if (read === undefined) {
      await endEnrollment(transaction, {
        enrollmentId: enrollment.id,
        status: 'cancelled',
        at: options.at,
      });
      return { kind: 'ended' };
    }
    const result = await enterStep(transaction, enrollment, { stepId: step.id, at: options.at });
    const visit = { ...options, enrollment, definition, depth, result, lead: read.lead };
    const decision = await decide(transaction, step, visit);
    if (decision.kind === 'wait' || decision.kind === 'send') {
      return pause(transaction, visit, decision);
    }
    step = await closeStep(transaction, {
      enrollment,
      definition,
      step,
      resultId: result.id,
      verdict: decision,
      at: options.at,
    });
  }
  return { kind: 'ended' };
}

export function openStep(
  database: Database,
  { enrollmentId, ...options }: StepOptions & { enrollmentId: string },
): Promise<OpenedStep> {
  return database.transaction(async (transaction): Promise<OpenedStep> => {
    const enrollment = await lockEnrollment(transaction, enrollmentId);
    return enrollment?.status === 'active'
      ? walk(transaction, enrollment, options)
      : { kind: 'ended' };
  });
}
