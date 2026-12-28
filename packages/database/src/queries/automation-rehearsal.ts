import { decideBranch, fillMapping, lookupOutputFields } from '@swift-wing/shared';
import type {
  LeadFacts,
  LookupOutput,
  WorkflowStep,
  WorkflowTestOutcome,
} from '@swift-wing/shared';
import type { Transaction } from '../create-database.ts';
import type { workflowTests } from '../schema/index.ts';
import type { WorkflowLead } from './automation-leads.ts';
import { isDoNotContact } from './do-not-contact.ts';
import type { ListColumn } from './list-columns.ts';
import { isLeadInList } from './move-lead.ts';

export type FoundValue = { output: LookupOutput; value: string; isVerified: boolean };
export type Rehearsed = {
  outcome: WorkflowTestOutcome;
  branch?: 'yes' | 'no';
  decidedByRuleId?: string | null;
};
type Scene = {
  test: Pick<typeof workflowTests.$inferSelect, 'workspaceId' | 'sheetId' | 'rowId'>;
  lead: WorkflowLead;
  facts: LeadFacts;
};
type ListStep = Extract<WorkflowStep, { type: 'change_list' }>;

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

export async function rehearse(
  transaction: Transaction,
  step: WorkflowStep,
  scene: Scene,
): Promise<Rehearsed | undefined> {
  switch (step.type) {
    case 'if_else': {
      const { branch, ruleId } = decideBranch(step, scene.facts);
      return { outcome: 'decided', branch, decidedByRuleId: ruleId };
    }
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
