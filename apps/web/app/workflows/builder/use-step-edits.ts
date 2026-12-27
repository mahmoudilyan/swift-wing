import {
  describeStep,
  findStep,
  insertStep,
  listSteps,
  moveStep,
  removeStep,
} from '@swift-wing/shared';
import type { WorkflowPlace, WorkflowStart, WorkflowStep } from '@swift-wing/shared';
import { describeMove } from '../describe-place.ts';
import { findNextPlace } from '../find-next-place.ts';
import { replaceStep } from './replace-step.ts';
import { createStep } from './step-choices.ts';
import type { StepKind } from './step-choices.ts';
import type { BuilderState } from './use-builder.ts';

function makeId() {
  return crypto.randomUUID();
}

function findBefore(steps: ReturnType<typeof listSteps>, stepId: string) {
  return steps.find(({ step }) => step.id === stepId)?.before.at(-1);
}

export function useStepEdits({ ask, definition, edit, focus, names, open, panel }: BuilderState) {
  function moveTo(stepId: string, place: WorkflowPlace) {
    const next = moveStep(definition, stepId, place);
    if (next === undefined) {
      return;
    }
    edit(next, describeMove(next, stepId, names));
    if (panel?.kind === 'move') {
      open(null);
    }
    focus({ kind: 'step', stepId });
  }

  function removeNow(stepId: string) {
    const step = findStep(definition, stepId);
    const before = findBefore(listSteps(definition), stepId);
    if (step !== undefined) {
      edit(removeStep(definition, stepId), `${describeStep(step, names).name} removed.`);
      open(null);
      focus(before === undefined ? { kind: 'start' } : { kind: 'step', stepId: before.id });
    }
  }

  return {
    changeStart: (start: WorkflowStart) => {
      edit({ ...definition, start });
    },
    changeTimeZone: (timeZone: string) => {
      edit({ ...definition, timeZone });
    },
    changeStep: (step: WorkflowStep) => {
      edit(replaceStep(definition, step));
    },
    addStep: (kind: StepKind, place: WorkflowPlace) => {
      const step = createStep(kind, makeId);
      const next = insertStep(definition, place, step);
      if (next !== undefined) {
        edit(next);
        open({ kind: 'step', stepId: step.id });
      }
    },
    moveTo,
    moveBy: (stepId: string, direction: 'up' | 'down') => {
      const place = findNextPlace(definition, stepId, direction);
      if (place !== undefined) {
        moveTo(stepId, place);
      }
    },
    remove: (stepId: string) => {
      const step = findStep(definition, stepId);
      const count = step?.type === 'if_else' ? listSteps({ steps: step.no }).length : 0;
      if (count > 0) {
        ask({ kind: 'remove-step', stepId, count });
      } else {
        removeNow(stepId);
      }
    },
    removeNow,
  };
}
