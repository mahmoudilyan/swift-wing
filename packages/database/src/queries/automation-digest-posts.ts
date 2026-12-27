import { findStep, nextStep } from '@swift-wing/shared';
import type { Platform, WorkflowDefinition, WorkflowStep } from '@swift-wing/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  workflowDigests,
  workflowEnrollments,
  workflows,
  workflowStepResults,
  workflowVersions,
} from '../schema/index.ts';
import { readWorkflowLeads } from './automation-leads.ts';
import type { WorkflowLead } from './automation-leads.ts';
import { answerSend, claim, sent, wasInterrupted } from './automation-sends.ts';
import type { Claim, SendAnswer, SendOptions } from './automation-sends.ts';
import {
  findAccountFailure,
  findFailedStatus,
  noteFailure,
  wasTakenOut,
} from './automation-steps.ts';
import type { Verdict } from './automation-steps.ts';
import { findDoNotContact } from './do-not-contact.ts';
import { isOneOf } from './id-lists.ts';

export type ClaimedDigest = {
  kind: 'send';
  sendId: string;
  workspaceId: string;
  step: Extract<WorkflowStep, { type: 'post_to_slack' }>;
  workflow: { id: string; name: string };
  leads: WorkflowLead[];
};

async function lockMembers(transaction: Transaction, digestId: string) {
  return transaction
    .select({
      resultId: workflowStepResults.id,
      enrollmentId: workflowEnrollments.id,
      workspaceId: workflowEnrollments.workspaceId,
      sheetId: workflowEnrollments.sheetId,
      rowId: workflowEnrollments.rowId,
    })
    .from(workflowStepResults)
    .innerJoin(workflowEnrollments, eq(workflowEnrollments.id, workflowStepResults.enrollmentId))
    .where(
      and(
        eq(workflowStepResults.digestId, digestId),
        eq(workflowStepResults.status, 'open'),
        eq(workflowEnrollments.status, 'active'),
      ),
    )
    .orderBy(asc(workflowEnrollments.id))
    .for('no key update');
}

type Member = Awaited<ReturnType<typeof lockMembers>>[number];

async function readDigest(transaction: Transaction, digestId: string) {
  const [digest] = await transaction
    .select({
      status: workflowDigests.status,
      stepId: workflowDigests.stepId,
      definition: workflowVersions.definition,
      workflowId: workflows.id,
      name: workflows.name,
      workspaceId: workflows.workspaceId,
    })
    .from(workflowDigests)
    .innerJoin(workflowVersions, eq(workflowVersions.id, workflowDigests.versionId))
    .innerJoin(workflows, eq(workflows.id, workflowDigests.workflowId))
    .where(eq(workflowDigests.id, digestId))
    .for('no key update', { of: workflowDigests });
  const step = digest && findStep(digest.definition, digest.stepId);
  return digest?.status === 'posting' && step?.type === 'post_to_slack'
    ? { ...digest, step }
    : undefined;
}

type PostingDigest = NonNullable<Awaited<ReturnType<typeof readDigest>>>;

type ClosingStep = { definition: WorkflowDefinition; step: WorkflowStep; workflowId: string };

async function closeMembers(
  transaction: Transaction,
  { definition, step, workflowId }: ClosingStep,
  { members, verdict, at }: { members: readonly Member[]; verdict: Verdict; at: Date },
) {
  if (members.length === 0) {
    return;
  }
  const ofResults = isOneOf(
    workflowStepResults.id,
    members.map(({ resultId }) => resultId),
  );
  const ofEnrollments = isOneOf(
    workflowEnrollments.id,
    members.map(({ enrollmentId }) => enrollmentId),
  );
  if (verdict.kind === 'fail') {
    const status = await findFailedStatus(transaction, { workflowId, stepId: step.id });
    await transaction
      .update(workflowStepResults)
      .set({
        status: 'failed',
        failureCode: verdict.code,
        failureDetail: verdict.detail ?? null,
        finishedAt: at,
      })
      .where(ofResults);
    await transaction
      .update(workflowEnrollments)
      .set({ status, finishedAt: at, wakeAt: null })
      .where(ofEnrollments);
    return;
  }
  await transaction
    .update(workflowStepResults)
    .set({ status: 'passed', outcome: verdict.outcome, finishedAt: at })
    .where(ofResults);
  const next = nextStep(definition, step.id);
  await transaction
    .update(workflowEnrollments)
    .set(
      next === undefined
        ? { status: 'finished', finishedAt: at, wakeAt: null }
        : { currentStepId: next.id, wakeAt: at },
    )
    .where(ofEnrollments);
}

async function cancelMembers(
  transaction: Transaction,
  { members, at }: { members: readonly Member[]; at: Date },
) {
  if (members.length > 0) {
    await transaction
      .update(workflowEnrollments)
      .set({ status: 'cancelled', finishedAt: at, wakeAt: null })
      .where(
        isOneOf(
          workflowEnrollments.id,
          members.map(({ enrollmentId }) => enrollmentId),
        ),
      );
  }
}

async function findLeads(
  transaction: Transaction,
  { workspaceId }: PostingDigest,
  members: readonly Member[],
) {
  const leads = new Map<string, WorkflowLead>();
  for (const sheetId of new Set(members.map((member) => member.sheetId))) {
    const rowIds = members.filter((member) => member.sheetId === sheetId).map(({ rowId }) => rowId);
    const found = await readWorkflowLeads(transaction, { workspaceId, sheetId, rowIds });
    const isListDeleted = found?.list.isDeleted ?? true;
    for (const lead of found?.leads ?? []) {
      leads.set(lead.rowId, { ...lead, isDeleted: lead.isDeleted || isListDeleted });
    }
  }
  return leads;
}

async function readMemberLeads(
  transaction: Transaction,
  digest: PostingDigest,
  members: readonly Member[],
) {
  const { workspaceId, definition } = digest;
  const leads = await findLeads(transaction, digest, members);
  const keys = [...leads.values()].flatMap((lead) => lead.keys);
  const entries = await findDoNotContact(transaction, { workspaceId, keys });
  const gone: Member[] = [];
  const refused: Member[] = [];
  const reached: { member: Member; lead: WorkflowLead }[] = [];
  for (const member of members) {
    const lead = leads.get(member.rowId);
    const enrollment = { id: member.enrollmentId, sheetId: member.sheetId };
    if (
      lead === undefined ||
      (lead.isDeleted && !(await wasTakenOut(transaction, enrollment, definition)))
    ) {
      gone.push(member);
    } else if (entries.find(lead.keys) === undefined) {
      reached.push({ member, lead });
    } else {
      refused.push(member);
    }
  }
  return { gone, refused, reached };
}

async function finishDigest(
  transaction: Transaction,
  { digestId, status, at }: { digestId: string; status: 'posted' | 'failed'; at: Date },
) {
  await transaction
    .update(workflowDigests)
    .set({ status, postedAt: status === 'posted' ? at : null })
    .where(eq(workflowDigests.id, digestId));
}

type Closed = { kind: 'done'; enrollmentIds: string[] };

async function closeAll(
  transaction: Transaction,
  digest: PostingDigest,
  {
    digestId,
    members,
    verdict,
    at,
  }: { digestId: string; members: readonly Member[]; verdict: Verdict; at: Date },
): Promise<Closed> {
  if (verdict.kind === 'fail' && members.length > 0) {
    const { step, workflowId, workspaceId } = digest;
    const { code, detail = null } = verdict;
    await noteFailure(transaction, { workflowId, workspaceId, step, code, detail, at });
  }
  await closeMembers(transaction, digest, { members, verdict, at });
  await finishDigest(transaction, {
    digestId,
    status: verdict.kind === 'fail' ? 'failed' : 'posted',
    at,
  });
  return { kind: 'done', enrollmentIds: members.map(({ enrollmentId }) => enrollmentId) };
}

async function claimPost(
  transaction: Transaction,
  { workspaceId }: PostingDigest,
  {
    digestId,
    isEmpty,
    platformsSetUp,
  }: { digestId: string; isEmpty: boolean; platformsSetUp: readonly Platform[] },
): Promise<Claim> {
  const send = { digestId, attempt: 1 };
  if (isEmpty) {
    return { kind: 'known', verdict: sent };
  }
  if (await wasInterrupted(transaction, send)) {
    return claim(transaction, { ...send, canRepeat: false });
  }
  const code = await findAccountFailure(transaction, {
    workspaceId,
    platform: 'slack',
    platformsSetUp,
  });
  return code === undefined
    ? claim(transaction, { ...send, canRepeat: false })
    : { kind: 'known', verdict: { kind: 'fail', code } };
}

export function claimDigest(
  database: Database,
  { digestId, at, platformsSetUp }: Omit<SendOptions, 'canSign'> & { digestId: string },
): Promise<ClaimedDigest | Closed> {
  return database.transaction(async (transaction): Promise<ClaimedDigest | Closed> => {
    const locked = await lockMembers(transaction, digestId);
    const digest = await readDigest(transaction, digestId);
    if (digest === undefined) {
      return { kind: 'done', enrollmentIds: [] };
    }
    const { definition, step, workflowId, workspaceId, name } = digest;
    const { gone, refused, reached } = await readMemberLeads(transaction, digest, locked);
    await cancelMembers(transaction, { members: gone, at });
    const verdict: Verdict = { kind: 'pass', outcome: 'do_not_contact' };
    await closeMembers(
      transaction,
      { definition, step, workflowId },
      { members: refused, verdict, at },
    );
    const claimed = await claimPost(transaction, digest, {
      digestId,
      platformsSetUp,
      isEmpty: reached.length === 0,
    });
    if (claimed.kind === 'send') {
      const leads = reached.map(({ lead }) => lead);
      return { ...claimed, step, leads, workspaceId, workflow: { id: workflowId, name } };
    }
    const closed = await closeAll(transaction, digest, {
      digestId,
      at,
      members: reached.map(({ member }) => member),
      verdict: claimed.verdict,
    });
    const others = [...gone, ...refused].map(({ enrollmentId }) => enrollmentId);
    return { ...closed, enrollmentIds: [...closed.enrollmentIds, ...others] };
  });
}

export function saveDigest(
  database: Database,
  {
    answer,
    at,
    digestId,
    sendId,
  }: { answer: SendAnswer; at: Date; digestId: string; sendId: string },
): Promise<string[]> {
  return database.transaction(async (transaction) => {
    const members = await lockMembers(transaction, digestId);
    const digest = await readDigest(transaction, digestId);
    await answerSend(transaction, sendId, answer, at);
    if (digest === undefined || answer.status === 'not_sent') {
      return [];
    }
    const { verdict } = answer;
    return (await closeAll(transaction, digest, { digestId, members, verdict, at })).enrollmentIds;
  });
}

export function failDigest(
  database: Database,
  { digestId, at }: { digestId: string; at: Date },
): Promise<string[]> {
  return database.transaction(async (transaction) => {
    const members = await lockMembers(transaction, digestId);
    const digest = await readDigest(transaction, digestId);
    const verdict: Verdict = { kind: 'fail', code: 'no_answer' };
    return digest === undefined
      ? []
      : (await closeAll(transaction, digest, { digestId, members, verdict, at })).enrollmentIds;
  });
}
