import { findStep } from '@swift-wing/shared';
import type { Platform, SignalFacts, WorkflowStep } from '@swift-wing/shared';
import { and, eq } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  signalHits,
  trackedSignals,
  workflowBatches,
  workflows,
  workflowSends,
  workflowStepResults,
  workflowVersions,
} from '../schema/index.ts';
import type { sendStatus } from '../schema/index.ts';
import type { WorkflowLead } from './automation-leads.ts';
import {
  closeStep,
  findAccountFailure,
  findHeldBack,
  lockEnrollment,
  readEnrolledLead,
} from './automation-steps.ts';
import type { Verdict } from './automation-steps.ts';

type SendStatus = (typeof sendStatus.enumValues)[number];
type SendOwner = { stepResultId: string } | { digestId: string };
type SendingStep = Extract<
  WorkflowStep,
  { type: 'send_to_hubspot' | 'post_to_slack' | 'call_webhook' }
>;

export type SendOptions = { at: Date; platformsSetUp: readonly Platform[]; canSign: boolean };

export type SendAnswer =
  | { status: 'not_sent'; httpStatus?: number }
  | {
      status: Extract<SendStatus, 'sent' | 'refused' | 'unknown'>;
      verdict: Verdict;
      httpStatus?: number;
      remoteId?: string;
    };

export type StepSignal = { id: string; name: string; happenedAt: Date; facts: SignalFacts };

export type ClaimedStep = {
  kind: 'send';
  sendId: string;
  workspaceId: string;
  step: SendingStep;
  workflow: { id: string; name: string };
  list: { id: string; name: string };
  lead: WorkflowLead;
  signal: StepSignal | null;
};

export const sent: Verdict = { kind: 'pass', outcome: 'sent' };
const maybePosted: Verdict = { kind: 'fail', code: 'maybe_posted' };

export type Claim = { kind: 'send'; sendId: string } | { kind: 'known'; verdict: Verdict };

function isSendOf(owner: SendOwner) {
  return 'digestId' in owner
    ? eq(workflowSends.digestId, owner.digestId)
    : eq(workflowSends.stepResultId, owner.stepResultId);
}

export async function claim(
  transaction: Transaction,
  { attempt, canRepeat, ...owner }: SendOwner & { attempt: number; canRepeat: boolean },
): Promise<Claim> {
  const [created] = await transaction
    .insert(workflowSends)
    .values({ ...owner, attempt })
    .onConflictDoNothing()
    .returning({ id: workflowSends.id });
  if (created !== undefined) {
    return { kind: 'send', sendId: created.id };
  }
  const [existing] = await transaction
    .select({ id: workflowSends.id, status: workflowSends.status })
    .from(workflowSends)
    .where(and(isSendOf(owner), eq(workflowSends.attempt, attempt)))
    .for('update');
  if (existing === undefined) {
    throw new Error('A send disappeared while it was claimed');
  }
  const setStatus = (status: SendStatus) =>
    transaction.update(workflowSends).set({ status }).where(eq(workflowSends.id, existing.id));
  if (existing.status === 'not_sent' || (existing.status === 'sending' && canRepeat)) {
    await setStatus('sending');
    return { kind: 'send', sendId: existing.id };
  }
  if (existing.status === 'sending') {
    await setStatus('unknown');
    return { kind: 'known', verdict: maybePosted };
  }
  const verdicts = {
    sent,
    refused: { kind: 'fail', code: 'refused' },
    unknown: maybePosted,
  } as const;
  return { kind: 'known', verdict: verdicts[existing.status] };
}

export async function wasInterrupted(
  transaction: Transaction,
  { attempt, ...owner }: SendOwner & { attempt: number },
) {
  const [open] = await transaction
    .select({ id: workflowSends.id })
    .from(workflowSends)
    .where(
      and(isSendOf(owner), eq(workflowSends.attempt, attempt), eq(workflowSends.status, 'sending')),
    );
  return open !== undefined;
}

async function lockResult(transaction: Transaction, stepResultId: string) {
  const [owner] = await transaction
    .select({ enrollmentId: workflowStepResults.enrollmentId })
    .from(workflowStepResults)
    .where(eq(workflowStepResults.id, stepResultId));
  const enrollment = owner && (await lockEnrollment(transaction, owner.enrollmentId));
  if (enrollment?.status !== 'active') {
    return undefined;
  }
  const [result] = await transaction
    .select()
    .from(workflowStepResults)
    .where(eq(workflowStepResults.id, stepResultId))
    .for('no key update');
  const [version] = await transaction
    .select({ definition: workflowVersions.definition, name: workflows.name })
    .from(workflowVersions)
    .innerJoin(workflows, eq(workflows.id, workflowVersions.workflowId))
    .where(eq(workflowVersions.id, enrollment.versionId));
  if (result?.status !== 'open' || version === undefined) {
    return undefined;
  }
  const step = findStep(version.definition, result.stepId);
  return step === undefined ? undefined : { ...version, enrollment, result, step };
}

type LockedResult = NonNullable<Awaited<ReturnType<typeof lockResult>>>;

async function findVerdictBefore(
  transaction: Transaction,
  { enrollment: { workspaceId }, step }: Pick<LockedResult, 'enrollment' | 'step'>,
  { lead, options }: { lead: WorkflowLead; options: SendOptions },
): Promise<Verdict | undefined> {
  const heldBack = await findHeldBack(transaction, { workspaceId, lead });
  if (heldBack !== undefined) {
    return { kind: 'pass', outcome: heldBack };
  }
  if (step.type === 'call_webhook') {
    return options.canSign ? undefined : { kind: 'fail', code: 'not_set_up' };
  }
  const platform = step.type === 'send_to_hubspot' ? 'hubspot' : 'slack';
  const code = await findAccountFailure(transaction, {
    workspaceId,
    platform,
    platformsSetUp: options.platformsSetUp,
  });
  return code === undefined ? undefined : { kind: 'fail', code };
}

function isSendingStep(step: WorkflowStep): step is SendingStep {
  return ['send_to_hubspot', 'post_to_slack', 'call_webhook'].includes(step.type);
}

async function findSignal(transaction: Transaction, batchId: string): Promise<StepSignal | null> {
  const [signal] = await transaction
    .select({
      id: trackedSignals.id,
      name: trackedSignals.name,
      happenedAt: signalHits.happenedAt,
      facts: signalHits.facts,
    })
    .from(workflowBatches)
    .innerJoin(signalHits, eq(signalHits.eventId, workflowBatches.eventId))
    .innerJoin(trackedSignals, eq(trackedSignals.id, signalHits.signalId))
    .where(eq(workflowBatches.id, batchId));
  return signal ?? null;
}

export function claimSend(
  database: Database,
  { stepResultId, ...options }: SendOptions & { stepResultId: string },
): Promise<ClaimedStep | { kind: 'done' }> {
  return database.transaction(async (transaction): Promise<ClaimedStep | { kind: 'done' }> => {
    const locked = await lockResult(transaction, stepResultId);
    if (locked === undefined || !isSendingStep(locked.step)) {
      return { kind: 'done' };
    }
    const { definition, enrollment, name, result, step } = locked;
    const read = await readEnrolledLead(transaction, enrollment, definition);
    if (read === undefined) {
      return { kind: 'done' };
    }
    const { found, lead } = read;
    const send = { stepResultId, attempt: result.attempt };
    const canRepeat = step.type !== 'post_to_slack';
    const mayBePosted = !canRepeat && (await wasInterrupted(transaction, send));
    const before = mayBePosted
      ? undefined
      : await findVerdictBefore(transaction, locked, { lead, options });
    const claimed =
      before === undefined
        ? await claim(transaction, { ...send, canRepeat })
        : { kind: 'known' as const, verdict: before };
    if (claimed.kind === 'known') {
      const { verdict } = claimed;
      const closing = { enrollment, definition, step, resultId: result.id, verdict };
      await closeStep(transaction, { ...closing, at: options.at });
      return { kind: 'done' };
    }
    return {
      ...claimed,
      step,
      lead,
      workspaceId: enrollment.workspaceId,
      workflow: { id: enrollment.workflowId, name },
      list: { id: found.list.id, name: found.list.name },
      signal: await findSignal(transaction, enrollment.batchId),
    };
  });
}

export async function answerSend(
  transaction: Transaction,
  sendId: string,
  answer: SendAnswer,
  at: Date,
) {
  await transaction
    .update(workflowSends)
    .set({
      status: answer.status,
      httpStatus: answer.httpStatus ?? null,
      remoteId: 'remoteId' in answer ? (answer.remoteId ?? null) : null,
      answeredAt: at,
    })
    .where(eq(workflowSends.id, sendId));
}

export function saveSend(
  database: Database,
  {
    answer,
    at,
    sendId,
    stepResultId,
  }: { answer: SendAnswer; at: Date; sendId: string; stepResultId: string },
): Promise<void> {
  return database.transaction(async (transaction) => {
    const locked = await lockResult(transaction, stepResultId);
    await answerSend(transaction, sendId, answer, at);
    if (locked !== undefined && answer.status !== 'not_sent') {
      const { definition, enrollment, result, step } = locked;
      const { verdict } = answer;
      await closeStep(transaction, {
        enrollment,
        definition,
        step,
        resultId: result.id,
        verdict,
        at,
      });
    }
  });
}

export function failStep(
  database: Database,
  { stepResultId, at }: { stepResultId: string; at: Date },
): Promise<void> {
  return database.transaction(async (transaction) => {
    const locked = await lockResult(transaction, stepResultId);
    if (locked !== undefined) {
      const { definition, enrollment, result, step } = locked;
      await closeStep(transaction, {
        enrollment,
        definition,
        step,
        resultId: result.id,
        verdict: { kind: 'fail', code: 'no_answer' },
        at,
      });
    }
  });
}
