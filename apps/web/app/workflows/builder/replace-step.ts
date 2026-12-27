import type { WorkflowDefinition, WorkflowStep } from '@swift-wing/shared';

function replaceIn(steps: readonly WorkflowStep[], changed: WorkflowStep): WorkflowStep[] {
  return steps.map((step) => {
    if (step.id === changed.id) {
      return changed;
    }
    return step.type === 'if_else'
      ? { ...step, yes: replaceIn(step.yes, changed), no: replaceIn(step.no, changed) }
      : step;
  });
}

export function replaceStep(definition: WorkflowDefinition, step: WorkflowStep) {
  return { ...definition, steps: replaceIn(definition.steps, step) };
}
