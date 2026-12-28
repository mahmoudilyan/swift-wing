import { describeStep, listSteps } from '@swift-wing/shared';
import type {
  WorkflowDefinition,
  WorkflowNames,
  WorkflowPath,
  WorkflowPlace,
} from '@swift-wing/shared';

const branchWords = { yes: 'Yes', no: 'No' } as const;

function isOnPath(place: WorkflowPath, path: WorkflowPath) {
  return place.parentId === path.parentId && place.branch === path.branch;
}

function describePrevious(
  definition: WorkflowDefinition,
  place: WorkflowPlace,
  names: WorkflowNames,
) {
  const previous = listSteps(definition).find(
    (placed) => isOnPath(placed.place, place) && placed.place.index === place.index - 1,
  );
  if (previous !== undefined) {
    return { isFirst: false, words: `after ${describeStep(previous.step, names).name}` };
  }
  return place.branch === null
    ? { isFirst: false, words: 'after the start' }
    : { isFirst: true, words: `first under ${branchWords[place.branch]}` };
}

export function writePlaceKey({ branch, index, parentId }: WorkflowPlace) {
  return `${parentId ?? 'main'}:${branch ?? 'main'}:${index}`;
}

export function describePlace(
  definition: WorkflowDefinition,
  place: WorkflowPlace,
  names: WorkflowNames,
) {
  const { words } = describePrevious(definition, place, names);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function describeAdding(
  definition: WorkflowDefinition,
  place: WorkflowPlace,
  names: WorkflowNames,
) {
  const { isFirst, words } = describePrevious(definition, place, names);
  return isFirst ? `Add the ${words.replace('first', 'first step')}` : `Add a step ${words}`;
}

export function describeMove(definition: WorkflowDefinition, stepId: string, names: WorkflowNames) {
  const moved = listSteps(definition).find(({ step }) => step.id === stepId);
  if (moved === undefined) {
    return '';
  }
  const { words } = describePrevious(definition, moved.place, names);
  return `${describeStep(moved.step, names).name} moved. It now comes ${words}.`;
}
