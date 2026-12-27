import type { WorkflowOptions, WorkflowStep } from '@swift-wing/shared';

export function findMostCredits(
  steps: readonly WorkflowStep[],
  prices: WorkflowOptions['find'],
): number {
  return steps.reduce((total, step) => {
    if (step.type === 'find') {
      return total + prices[step.output].priceMicros;
    }
    return step.type === 'if_else'
      ? total + Math.max(findMostCredits(step.yes, prices), findMostCredits(step.no, prices))
      : total;
  }, 0);
}
