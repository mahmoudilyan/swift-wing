import type { WorkflowDefinition, WorkflowStep } from '@swift-wing/shared';

export function wait(id: string): WorkflowStep {
  return { id, type: 'wait', until: { kind: 'duration', amount: 3, unit: 'days' } };
}

export function find(id: string, output: 'work_email' | 'phone_number'): WorkflowStep {
  return { id, type: 'find', output, inputs: {}, skipWhenFilled: true };
}

type Paths = { yes?: WorkflowStep[]; no?: WorkflowStep[] };

export function ifElse(id: string, { yes = [], no = [] }: Paths = {}): WorkflowStep {
  const rule = {
    id: `${id}-rule`,
    field: { kind: 'field', field: 'job_title' },
    operator: 'is_not',
    value: { kind: 'state', state: 'empty' },
  } as const;
  return { id, type: 'if_else', join: 'and', rules: [rule], yes, no };
}

export function define(steps: WorkflowStep[]): WorkflowDefinition {
  return {
    schema: 1,
    timeZone: 'Europe/London',
    start: { type: 'by_hand', sheetId: null },
    steps,
  };
}
