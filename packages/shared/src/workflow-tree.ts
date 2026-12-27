import type { IfElseStep, WorkflowDefinition, WorkflowStep } from './workflow-definition.ts';

export type WorkflowBranch = 'yes' | 'no';

export type WorkflowPath =
  { parentId: null; branch: null } | { parentId: string; branch: WorkflowBranch };

export type WorkflowPlace = WorkflowPath & { index: number };

export type PlacedStep = {
  step: WorkflowStep;
  place: WorkflowPlace;
  before: readonly WorkflowStep[];
  depth: number;
};

const branches = ['yes', 'no'] as const;

type Level = Pick<PlacedStep, 'before' | 'depth'>;

function listPathSteps(
  steps: readonly WorkflowStep[],
  path: WorkflowPath,
  { before, depth }: Level,
): PlacedStep[] {
  return steps.flatMap((step, index) => {
    const earlier = [...before, ...steps.slice(0, index)];
    const placed: PlacedStep = { step, place: { ...path, index }, before: earlier, depth };
    if (step.type !== 'if_else') {
      return [placed];
    }
    const below = { before: [...earlier, step], depth: depth + 1 };
    return [
      placed,
      ...branches.flatMap((branch) =>
        listPathSteps(step[branch], { parentId: step.id, branch }, below),
      ),
    ];
  });
}

export function listSteps({ steps }: Pick<WorkflowDefinition, 'steps'>) {
  return listPathSteps(steps, { parentId: null, branch: null }, { before: [], depth: 1 });
}

function findPlacedStep(definition: WorkflowDefinition, stepId: string) {
  return listSteps(definition).find(({ step }) => step.id === stepId);
}

export function findStep(definition: WorkflowDefinition, stepId: string) {
  return findPlacedStep(definition, stepId)?.step;
}

function findIfElse(definition: WorkflowDefinition, stepId: string) {
  const step = findStep(definition, stepId);
  return step?.type === 'if_else' ? step : undefined;
}

function readPath(definition: WorkflowDefinition, path: WorkflowPath) {
  return path.parentId === null
    ? definition.steps
    : findIfElse(definition, path.parentId)?.[path.branch];
}

function replaceIn(
  steps: readonly WorkflowStep[],
  path: Extract<WorkflowPath, { parentId: string }>,
  replacement: WorkflowStep[],
): WorkflowStep[] {
  return steps.map((step) => {
    if (step.type !== 'if_else') {
      return step;
    }
    return step.id === path.parentId
      ? { ...step, [path.branch]: replacement }
      : {
          ...step,
          yes: replaceIn(step.yes, path, replacement),
          no: replaceIn(step.no, path, replacement),
        };
  });
}

function writePath(
  definition: WorkflowDefinition,
  path: WorkflowPath,
  replacement: WorkflowStep[],
): WorkflowDefinition {
  const steps =
    path.parentId === null ? replacement : replaceIn(definition.steps, path, replacement);
  return { ...definition, steps };
}

function appendToYes(step: IfElseStep, following: readonly WorkflowStep[]): IfElseStep {
  const last = step.yes.at(-1);
  return last?.type === 'if_else'
    ? { ...step, yes: [...step.yes.slice(0, -1), appendToYes(last, following)] }
    : { ...step, yes: [...step.yes, ...following] };
}

function countPlaces(steps: readonly WorkflowStep[]) {
  return steps.at(-1)?.type === 'if_else' ? steps.length : steps.length + 1;
}

export function insertStep(
  definition: WorkflowDefinition,
  place: WorkflowPlace,
  step: WorkflowStep,
) {
  const steps = readPath(definition, place);
  if (steps === undefined || place.index < 0 || place.index >= countPlaces(steps)) {
    return undefined;
  }
  const before = steps.slice(0, place.index);
  const after = steps.slice(place.index);
  return writePath(
    definition,
    place,
    step.type === 'if_else' ? [...before, appendToYes(step, after)] : [...before, step, ...after],
  );
}

function isSamePath(left: WorkflowPath, right: WorkflowPath) {
  return left.parentId === right.parentId && left.branch === right.branch;
}

export function moveStep(definition: WorkflowDefinition, stepId: string, place: WorkflowPlace) {
  const moving = findPlacedStep(definition, stepId);
  const isListed = listPlaces(definition, stepId).some(
    (listed) => isSamePath(listed, place) && listed.index === place.index,
  );
  if (moving === undefined || !isListed) {
    return undefined;
  }
  const steps = readPath(definition, moving.place) ?? [];
  const without = writePath(
    definition,
    moving.place,
    steps.filter(({ id }) => id !== stepId),
  );
  const isShifted = isSamePath(moving.place, place) && place.index > moving.place.index;
  return insertStep(without, isShifted ? { ...place, index: place.index - 1 } : place, moving.step);
}

export function removeStep(definition: WorkflowDefinition, stepId: string) {
  const removed = findPlacedStep(definition, stepId);
  if (removed === undefined) {
    return definition;
  }
  const steps = readPath(definition, removed.place) ?? [];
  const replacement = removed.step.type === 'if_else' ? removed.step.yes : [];
  return writePath(
    definition,
    removed.place,
    steps.toSpliced(removed.place.index, 1, ...replacement),
  );
}

function listPathPlaces(
  steps: readonly WorkflowStep[],
  path: WorkflowPath,
  movingStepId: string | undefined,
): WorkflowPlace[] {
  const movingIndex = steps.findIndex(({ id }) => id === movingStepId);
  const changesNothing = (index: number) =>
    movingIndex !== -1 && (index === movingIndex || index === movingIndex + 1);
  return Array.from({ length: countPlaces(steps) }, (_, index) => index).flatMap((index) => {
    const step = steps[index];
    const here = changesNothing(index) ? [] : [{ ...path, index }];
    const below =
      step?.type === 'if_else' && step.id !== movingStepId
        ? branches.flatMap((branch) =>
            listPathPlaces(step[branch], { parentId: step.id, branch }, movingStepId),
          )
        : [];
    return [...here, ...below];
  });
}

export function listPlaces(definition: WorkflowDefinition, movingStepId?: string) {
  return listPathPlaces(definition.steps, { parentId: null, branch: null }, movingStepId);
}

export function nextStep(
  definition: WorkflowDefinition,
  stepId: string,
  branch: WorkflowBranch | null = null,
) {
  const current = findPlacedStep(definition, stepId);
  if (current?.step.type === 'if_else') {
    return branch === null ? undefined : current.step[branch][0];
  }
  return current === undefined
    ? undefined
    : readPath(definition, current.place)?.[current.place.index + 1];
}
