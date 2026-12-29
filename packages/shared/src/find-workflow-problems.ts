import {
  findSampleProblem,
  findStartList,
  findStepProblems,
  isTimeZone,
  save,
  when,
} from './find-step-problems.ts';
import type { Finding, WorkflowProblem } from './find-step-problems.ts';
import type { WorkflowContext } from './workflow-context.ts';
import type { WorkflowDefinition, WorkflowStart } from './workflow-definition.ts';
import { listSteps } from './workflow-tree.ts';
import type { PlacedStep } from './workflow-tree.ts';

export const maximumWorkflowSteps = 50;
export const maximumWorkflowDepth = 5;

function isUnreadable(placed: readonly PlacedStep[]) {
  const ids = placed.flatMap(({ step }) =>
    step.type === 'if_else' ? [step.id, ...step.rules.map(({ id }) => id)] : [step.id],
  );
  const followsIfElse = placed.some(
    ({ place, before }) => place.index > 0 && before.at(-1)?.type === 'if_else',
  );
  return followsIfElse || new Set(ids).size < ids.length;
}

function isDeletedSignal(start: WorkflowStart, { signals }: WorkflowContext) {
  return (
    start.type === 'signal_happens' &&
    start.signalId !== null &&
    signals !== undefined &&
    !signals.some(({ id }) => id === start.signalId)
  );
}

function findStartProblems(definition: WorkflowDefinition, context: WorkflowContext): Finding[] {
  const { start, timeZone } = definition;
  if (start === null) {
    return [save('type', 'Choose a start')];
  }
  const needsList = start.type === 'lead_joins_list' || start.type === 'schedule';
  return [
    ...when(needsList && start.sheetId === null, save('sheetId', 'Choose a list')),
    ...when(
      start.sheetId !== null && findStartList({ definition, context }) === undefined,
      save('sheetId', 'This list was deleted. Choose another.'),
    ),
    ...when(
      isDeletedSignal(start, context),
      save('signalId', 'This signal was deleted. Choose another.'),
    ),
    ...when(!isTimeZone(timeZone), save('timeZone', 'Choose a time zone')),
  ];
}

function findPlaceProblems({ step, depth }: PlacedStep, position: number): Finding[] {
  return [
    ...when(
      position === maximumWorkflowSteps,
      save('steps', `A workflow has ${maximumWorkflowSteps} steps at most`),
    ),
    ...when(
      step.type === 'if_else' && depth === maximumWorkflowDepth + 1,
      save('place', `An If / else can be ${maximumWorkflowDepth} deep at most`),
    ),
  ];
}

export function findWorkflowProblems(
  definition: WorkflowDefinition,
  context: WorkflowContext,
): WorkflowProblem[] {
  const placed = listSteps(definition);
  if (isUnreadable(placed)) {
    return [{ stepId: null, ...save('steps', "This workflow can't be read. Reload the page.") }];
  }
  const ofWorkflow = [
    ...findStartProblems(definition, context),
    ...when(placed.length === 0, save('steps', 'Add a step')),
  ];
  return [
    ...ofWorkflow.map((finding) => ({ stepId: null, ...finding })),
    ...placed.flatMap((item, position) =>
      [
        ...findPlaceProblems(item, position),
        ...findStepProblems(item.step, { context, definition, before: item.before }),
        ...findSampleProblem(item.step, context),
      ].map((finding) => ({ stepId: item.step.id, ...finding })),
    ),
  ];
}
