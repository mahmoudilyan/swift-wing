import type { SignalAction } from './tracked-signal.ts';
import type { LeafStep, WorkflowDefinition, WorkflowStep } from './workflow-definition.ts';
import { defaultHubspotMapping } from './workflow-starters.ts';

type StepAction = Exclude<SignalAction, { type: 'start_workflow' }>;

export const signalSlackMessage = '{{company}}';

const inputs = {
  name: { kind: 'field', field: 'name' },
  company: { kind: 'field', field: 'company' },
} as const;

function describeStep(action: StepAction, id: string): LeafStep {
  switch (action.type) {
    case 'find_email':
      return { id, type: 'find', output: 'work_email', inputs, skipWhenFilled: true };
    case 'find_phone':
      return { id, type: 'find', output: 'phone_number', inputs, skipWhenFilled: true };
    case 'post_to_slack':
      return { ...action, id, each: 'lead', message: signalSlackMessage };
    case 'send_to_hubspot':
      return { id, type: 'send_to_hubspot', mapping: defaultHubspotMapping };
    case 'call_webhook':
      return { ...action, id };
    case 'add_to_audience':
      return { ...action, id, removeWhenLeft: false };
  }
}

export function readStepAction(step: WorkflowStep): StepAction['type'] | null {
  switch (step.type) {
    case 'find':
      return findActions[step.output] ?? null;
    case 'post_to_slack':
    case 'send_to_hubspot':
    case 'call_webhook':
    case 'add_to_audience':
      return step.type;
    default:
      return null;
  }
}

const findActions: Partial<
  Record<Extract<LeafStep, { type: 'find' }>['output'], StepAction['type']>
> = {
  work_email: 'find_email',
  phone_number: 'find_phone',
};

export function listStepActions(actions: readonly SignalAction[]): StepAction[] {
  return actions.flatMap((action) => (action.type === 'start_workflow' ? [] : [action]));
}

export function createSignalDefinition({
  signalId,
  actions,
  previousSteps,
  makeId,
}: {
  signalId: string;
  actions: readonly SignalAction[];
  previousSteps: readonly WorkflowStep[];
  makeId: () => string;
}): WorkflowDefinition {
  return {
    schema: 1,
    timeZone: 'UTC',
    start: { type: 'signal_happens', sheetId: null, signalId },
    steps: listStepActions(actions).map((action) => {
      const previous = previousSteps.find((step) => readStepAction(step) === action.type);
      return describeStep(action, previous?.id ?? makeId());
    }),
  };
}
