import { asksHubspot, decideBranch, fillMapping, lookupOutputFields } from '@swift-wing/shared';
import type {
  LeadFacts,
  LookupOutput,
  Platform,
  WorkflowStep,
  WorkflowTestOutcome,
} from '@swift-wing/shared';
import type { Transaction } from '../create-database.ts';
import type { workflowTests } from '../schema/index.ts';
import type { WorkflowLead } from './automation-leads.ts';
import { prepareQuestion } from './automation-questions.ts';
import type { HubspotAsk } from './automation-questions.ts';
import { isDoNotContact } from './do-not-contact.ts';
import type { ListColumn } from './list-columns.ts';
import { isLeadInList } from './move-lead.ts';

export type FoundValue = { output: LookupOutput; value: string; isVerified: boolean };
export type Rehearsed = {
  outcome: WorkflowTestOutcome;
  branch?: 'yes' | 'no';
  decidedByRuleId?: string | null;
};
export type TestAnswer = { stepId: string; isInHubspot: boolean };
export type TestQuestion = HubspotAsk & { stepId: string };
type Scene = {
  test: Pick<typeof workflowTests.$inferSelect, 'workspaceId' | 'sheetId' | 'rowId'>;
  lead: WorkflowLead;
  facts: LeadFacts;
  answer?: TestAnswer | undefined;
  platformsSetUp: readonly Platform[];
};
type ListStep = Extract<WorkflowStep, { type: 'change_list' }>;
type IfElseStep = Extract<WorkflowStep, { type: 'if_else' }>;

export function withFoundValues(
  facts: LeadFacts,
  found: readonly FoundValue[],
  columns: readonly Pick<ListColumn, 'field' | 'id'>[],
): LeadFacts {
  return found.reduce((current, { output, value, isVerified }) => {
    const field = lookupOutputFields[output];
    const column = columns.find((candidate) => candidate.field === field);
    return {
      fields: { ...current.fields, [field]: value },
      columns: { ...current.columns, ...(column === undefined ? {} : { [column.id]: value }) },
      isEmailVerified: field === 'work_email' ? isVerified : current.isEmailVerified,
    };
  }, facts);
}

async function rehearseMove(
  transaction: Transaction,
  { action, sheetId: targetSheetId }: ListStep,
  { test: { workspaceId, sheetId, rowId } }: Scene,
): Promise<Rehearsed> {
  const isThere =
    targetSheetId !== null &&
    (await isLeadInList(transaction, { workspaceId, sheetId, rowId, targetSheetId }));
  if (action === 'add') {
    return { outcome: isThere ? 'already_there' : 'would_join' };
  }
  return { outcome: isThere ? 'would_leave' : 'already_gone' };
}

async function rehearseSending(
  transaction: Transaction,
  step: WorkflowStep,
  { test: { workspaceId }, lead, facts }: Scene,
): Promise<Rehearsed> {
  if (await isDoNotContact(transaction, { workspaceId, leadKeys: lead.keys })) {
    return { outcome: 'do_not_contact' };
  }
  if (step.type === 'send_to_hubspot' && !('email' in fillMapping(step.mapping, facts))) {
    return { outcome: 'needs_email' };
  }
  return { outcome: step.type === 'add_to_audience' ? 'would_join' : 'not_sent' };
}

function rehearseDecision(step: IfElseStep, facts: LeadFacts): Rehearsed {
  const { branch, ruleId } = decideBranch(step, facts);
  return { outcome: 'decided', branch, decidedByRuleId: ruleId };
}

async function rehearseQuestion(
  transaction: Transaction,
  step: IfElseStep,
  { answer, facts, lead, platformsSetUp, test: { workspaceId } }: Scene,
): Promise<Rehearsed | TestQuestion> {
  if (!asksHubspot(step)) {
    return rehearseDecision(step, facts);
  }
  if (answer?.stepId === step.id) {
    return rehearseDecision(step, { ...facts, isInHubspot: answer.isInHubspot });
  }
  const asked = { lead: { ...lead, facts }, platformsSetUp, workspaceId };
  const prepared = await prepareQuestion(transaction, asked);
  switch (prepared.kind) {
    case 'ask':
      return { ...prepared, stepId: step.id };
    case 'obstacle':
      return { outcome: 'hubspot_not_ready' };
    case 'sample':
      return rehearseDecision(step, { ...facts, isInHubspot: false });
  }
}

export async function rehearse(
  transaction: Transaction,
  step: WorkflowStep,
  scene: Scene,
): Promise<Rehearsed | TestQuestion | undefined> {
  switch (step.type) {
    case 'if_else':
      return rehearseQuestion(transaction, step, scene);
    case 'wait':
      return { outcome: 'not_waited' };
    case 'change_list':
      return rehearseMove(transaction, step, scene);
    case 'find':
      return step.skipWhenFilled && scene.facts.fields[lookupOutputFields[step.output]]
        ? { outcome: 'already_had' }
        : undefined;
    default:
      return rehearseSending(transaction, step, scene);
  }
}
