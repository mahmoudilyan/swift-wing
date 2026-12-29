import { asksHubspot, chooseHubspotKeys, decideBranch } from '@swift-wing/shared';
import type { HubspotKeys, Platform } from '@swift-wing/shared';
import type { Database, Transaction } from '../create-database.ts';
import type { WorkflowLead } from './automation-leads.ts';
import { lockResult } from './automation-open-result.ts';
import type { LockedResult } from './automation-open-result.ts';
import { closeStep, readEnrolledLead } from './automation-steps.ts';
import type { StepOptions, Verdict } from './automation-steps.ts';
import { readDataSource } from './data-source.ts';
import { findHubspotReader } from './hubspot-account.ts';
import type { HubspotReader } from './hubspot-account.ts';

export type HubspotAsk = {
  kind: 'ask';
  workspaceId: string;
  connectionId: string;
  keys: HubspotKeys;
};
type Asked = { lead: Pick<WorkflowLead, 'facts'>; workspaceId: string };
type Preparation =
  | HubspotAsk
  | { kind: 'sample' }
  | { kind: 'obstacle'; code: NonNullable<HubspotReader['obstacle']> };

export async function prepareQuestion(
  transaction: Pick<Database, 'select'>,
  { lead, platformsSetUp, workspaceId }: Asked & { platformsSetUp: readonly Platform[] },
): Promise<Preparation> {
  if ((await readDataSource(transaction))?.dataKind === 'sample') {
    return { kind: 'sample' };
  }
  const reader = await findHubspotReader(transaction, { workspaceId, platformsSetUp });
  if (reader.obstacle !== null) {
    return { kind: 'obstacle', code: reader.obstacle };
  }
  const { connectionId } = reader;
  return { kind: 'ask', workspaceId, connectionId, keys: chooseHubspotKeys(lead.facts) };
}

function decideWithAnswer(
  { step }: Pick<LockedResult, 'step'>,
  { lead }: Pick<Asked, 'lead'>,
  isInHubspot: boolean,
): Verdict | undefined {
  if (step.type !== 'if_else') {
    return undefined;
  }
  const { branch } = decideBranch(step, { ...lead.facts, isInHubspot });
  return { kind: 'pass', outcome: 'decided', branch };
}

async function close(
  transaction: Transaction,
  { definition, enrollment, result, step }: LockedResult,
  { at, verdict }: { at: Date; verdict: Verdict | undefined },
) {
  if (verdict !== undefined) {
    const closing = { enrollment, definition, step, resultId: result.id };
    await closeStep(transaction, { ...closing, verdict, at });
  }
}

export async function claimQuestion(
  transaction: Transaction,
  {
    lead,
    locked,
    options: { at, platformsSetUp },
  }: { lead: WorkflowLead; locked: LockedResult; options: StepOptions },
): Promise<HubspotAsk | { kind: 'done' }> {
  if (!asksHubspot(locked.step)) {
    return { kind: 'done' };
  }
  const { workspaceId } = locked.enrollment;
  const prepared = await prepareQuestion(transaction, { lead, platformsSetUp, workspaceId });
  if (prepared.kind === 'ask') {
    return prepared;
  }
  const verdict =
    prepared.kind === 'obstacle'
      ? ({ kind: 'fail', code: prepared.code } as const)
      : decideWithAnswer(locked, { lead }, false);
  await close(transaction, locked, { at, verdict });
  return { kind: 'done' };
}

export function saveHubspotAnswer(
  database: Database,
  { at, isInHubspot, stepResultId }: { stepResultId: string; isInHubspot: boolean; at: Date },
): Promise<void> {
  return database.transaction(async (transaction) => {
    const locked = await lockResult(transaction, stepResultId);
    const read =
      locked && (await readEnrolledLead(transaction, locked.enrollment, locked.definition));
    if (locked !== undefined && read !== undefined) {
      await close(transaction, locked, {
        at,
        verdict: decideWithAnswer(locked, read, isInHubspot),
      });
    }
  });
}
