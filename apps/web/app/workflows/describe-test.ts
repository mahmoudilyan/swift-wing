import {
  capitalise,
  describeDecision,
  describeStep,
  formatCredits,
  findStep,
  listSteps,
  readHost,
} from '@swift-wing/shared';
import type {
  WorkflowDefinition,
  WorkflowNames,
  WorkflowStep,
  WorkflowTest,
  WorkflowTestOutcome,
} from '@swift-wing/shared';

export type TestedStep = WorkflowTest['steps'][number];
export type TestLine = { key: string; icon: 'check' | 'dash' | 'failed'; words: string };

const branchWords = { yes: 'Yes', no: 'No' } as const;

const failures: Partial<Record<WorkflowTestOutcome, string>> = {
  lookup_failed: 'The lookup failed',
  no_credits: 'No credits left',
  no_input_column: 'No column to look up with',
  needs_email: 'HubSpot needs an email',
  hubspot_not_ready: "HubSpot can't be asked yet",
};

const notes: Partial<Record<WorkflowTestOutcome, string>> = {
  ...failures,
  found_verified: 'Found and verified',
  found: 'Found',
  not_found: 'Nothing found',
  already_had: 'Already had one',
  not_waited: 'Not waited in a test',
};

function readReason(step: WorkflowStep, tested: TestedStep, names: WorkflowNames) {
  const { branch, decidedByRuleId } = tested;
  return step.type === 'if_else' && branch !== null
    ? {
        reason: describeDecision(step, { branch, ruleId: decidedByRuleId }, names),
        answer: branchWords[branch],
      }
    : undefined;
}

export function describeTestNote(step: WorkflowStep, tested: TestedStep, names: WorkflowNames) {
  const decision = readReason(step, tested, names);
  if (decision !== undefined) {
    const { answer, reason } = decision;
    return reason === '' ? answer : `${reason}, so ${answer}`;
  }
  return (
    notes[tested.outcome] ??
    (step.type === 'change_list' ? 'Not changed in a test' : 'Not sent in a test')
  );
}

function describeSending(step: WorkflowStep, names: WorkflowNames) {
  switch (step.type) {
    case 'send_to_hubspot':
      return 'Would create or update a HubSpot contact';
    case 'post_to_slack':
      return `Would post to ${describeStep(step, names).note}`;
    case 'call_webhook':
      return `Would call ${readHost(step.url)}`;
    default:
      return 'Not sent in a test';
  }
}

function describeWaiting(step: WorkflowStep, names: WorkflowNames) {
  const { note } = describeStep(step, names);
  return `Would wait ${note.startsWith('For ') ? note.slice(4) : note.replace('Until', 'until')}`;
}

function describeOutcome(step: WorkflowStep, tested: TestedStep, names: WorkflowNames) {
  const { note } = describeStep(step, names);
  const value = tested.value ?? 'a value';
  const words: Partial<Record<WorkflowTestOutcome, string>> = {
    found_verified: `Found ${value}`,
    found: `Found ${value}`,
    not_found: 'Found nothing',
    already_had: `Already had ${value}, so nothing was looked up`,
    needs_email: 'Would fail, HubSpot needs an email',
    hubspot_not_ready: "Would stop, HubSpot can't be asked. Connect it or sign in again",
    do_not_contact: 'Would be left out, this lead is on your do not contact list',
    not_waited: describeWaiting(step, names),
    would_join: `Would join ${note}`,
    would_leave: `Would leave ${note}`,
    already_there: `Already in ${note}`,
    already_gone: `Not in ${note}`,
  };
  return words[tested.outcome] ?? failures[tested.outcome] ?? describeSending(step, names);
}

const done: readonly WorkflowTestOutcome[] = [
  'found_verified',
  'found',
  'not_found',
  'already_had',
  'decided',
];

function pickIcon(outcome: WorkflowTestOutcome) {
  if (failures[outcome] !== undefined) {
    return 'failed';
  }
  return done.includes(outcome) ? 'check' : 'dash';
}

export function describeTestLines(
  definition: WorkflowDefinition,
  { steps }: Pick<WorkflowTest, 'steps'>,
  names: WorkflowNames,
): TestLine[] {
  return steps.flatMap((tested) => {
    const step = findStep(definition, tested.stepId);
    if (step === undefined) {
      return [];
    }
    const decision = readReason(step, tested, names);
    const words =
      decision === undefined
        ? describeOutcome(step, tested, names)
        : capitalise(
            [decision.reason, `so it took ${decision.answer}`]
              .filter((part) => part !== '')
              .join(', '),
          );
    return [{ key: tested.stepId, icon: pickIcon(tested.outcome), words }];
  });
}

export function describeTestCredits({ creditMicros }: Pick<TestedStep, 'creditMicros'>) {
  return creditMicros === 0 ? undefined : formatCredits(creditMicros);
}

export type TestSummary = { title: string; text: string; status: WorkflowTest['status'] };

export function nameLead({ company, name }: WorkflowTest['lead']) {
  return name || company || 'Unnamed lead';
}

function joinWays(ways: readonly string[]) {
  return ways.length === 0 ? 'went through' : `took ${ways.join(', then ')}`;
}

export function summariseTest(
  definition: WorkflowDefinition,
  test: WorkflowTest,
  names: WorkflowNames,
): TestSummary {
  const lead = nameLead(test.lead);
  if (test.status === 'running') {
    const total = listSteps(definition).length;
    const text = `Step ${Math.min(test.steps.length + 1, total)}`;
    return { status: test.status, title: `Testing with ${lead}`, text };
  }
  const last = test.steps.at(-1);
  const step = findStep(definition, last?.stepId ?? '');
  const place = step === undefined ? '' : ` at ${describeStep(step, names).name}`;
  if (test.status === 'failed') {
    return { status: test.status, title: `Test stopped${place}`, text: '' };
  }
  const ways = test.steps.flatMap(({ branch }) => (branch === null ? [] : [branchWords[branch]]));
  if (last !== undefined && failures[last.outcome] !== undefined) {
    const before = ways.length === 0 ? '' : ` ${joinWays(ways)}, then`;
    return {
      status: 'failed',
      title: 'Test finished',
      text: `${lead}${before} would stop${place}`,
    };
  }
  return { status: test.status, title: 'Test finished', text: `${lead} ${joinWays(ways)}` };
}
