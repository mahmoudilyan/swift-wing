import { describeStart, describeStep, findStep, listSteps } from '@swift-wing/shared';
import type { WorkflowDefinition, WorkflowStep, WorkflowTest } from '@swift-wing/shared';
import { formatCount, formatNumber } from '../../format-count.ts';
import type { BuilderState } from '../builder/use-builder.ts';
import { describeTestCredits, describeTestNote, nameLead } from '../describe-test.ts';
import { findStartLook, findStepLook } from '../step-looks.ts';
import type { StepLook } from '../step-looks.ts';

export type CanvasFacts = Pick<
  BuilderState,
  'definition' | 'names' | 'problems' | 'statistics' | 'workflow'
> & { result: WorkflowTest | null };

export type CanvasStep = StepLook & {
  name: string;
  note: string;
  label: string;
  count?: string | undefined;
  state?: 'failed' | 'problem' | 'not-taken' | undefined;
};

function listNotTaken(definition: WorkflowDefinition, { steps }: WorkflowTest) {
  return new Set(
    steps.flatMap(({ branch, stepId }) => {
      const step = findStep(definition, stepId);
      return step?.type !== 'if_else' || branch === null
        ? []
        : listSteps({ steps: step[branch === 'yes' ? 'no' : 'yes'] }).map(
            (placed) => placed.step.id,
          );
    }),
  );
}

function name(...parts: (string | undefined)[]) {
  return parts
    .filter((part) => part !== undefined && part !== '')
    .map((part) => `${part ?? ''}.`)
    .join(' ');
}

function describeTested(step: WorkflowStep, facts: CanvasFacts, result: WorkflowTest) {
  const words = describeStep(step, facts.names);
  const tested = result.steps.find(({ stepId }) => stepId === step.id);
  if (tested === undefined) {
    const isNotTaken = listNotTaken(facts.definition, result).has(step.id);
    return isNotTaken
      ? { ...words, state: 'not-taken' as const, label: name(words.name, words.note, 'Not taken') }
      : { ...words, label: name(words.name, words.note) };
  }
  const note = describeTestNote(step, tested, facts.names);
  const count = describeTestCredits(tested);
  return { ...words, note, count, label: name(words.name, note, count) };
}

function describeCounted(step: WorkflowStep, facts: CanvasFacts) {
  const { names, problems, statistics, workflow } = facts;
  const words = describeStep(step, names);
  const isSaved = workflow !== null && findStep(workflow.definition, step.id) !== undefined;
  const { failed = 0, reached = 0 } = statistics?.steps[step.id] ?? {};
  const count = isSaved ? formatNumber(reached) : undefined;
  if (failed > 0) {
    const share = `${formatNumber(failed)} of ${formatNumber(Math.max(reached, failed))}`;
    const note = `${share} refused`;
    const label = name(words.name, note, `${formatCount(reached, 'lead')} this month`);
    return { ...words, note, count, state: 'failed' as const, label };
  }
  const [problem] = problems.findOf(step.id);
  const leads = isSaved ? `${formatCount(reached, 'lead')} this month` : undefined;
  return problem === undefined
    ? { ...words, count, label: name(words.name, words.note, leads) }
    : {
        ...words,
        note: problem.message,
        count,
        state: 'problem' as const,
        label: name(words.name, problem.message.replace(/\.$/u, ''), leads),
      };
}

export function describeCanvasStep(step: WorkflowStep, facts: CanvasFacts): CanvasStep {
  const { result } = facts;
  return {
    ...findStepLook(step),
    ...(result === null ? describeCounted(step, facts) : describeTested(step, facts, result)),
  };
}

export function describeCanvasStart(facts: CanvasFacts): CanvasStep | null {
  const { definition, names, problems, result, statistics } = facts;
  const { start } = definition;
  if (start === null) {
    return null;
  }
  const look = findStartLook(start.type);
  const words = describeStart(start, names);
  if (result !== null) {
    const note = nameLead(result.lead);
    return { ...look, ...words, note, label: name(words.name, note) };
  }
  const [problem] = problems.findOf(null);
  const count = statistics === null ? undefined : formatNumber(statistics.started);
  const leads =
    statistics === null ? undefined : `${formatCount(statistics.started, 'lead')} this month`;
  return problem === undefined
    ? { ...look, ...words, count, label: name(words.name, words.note, leads) }
    : {
        ...look,
        ...words,
        note: problem.message,
        count,
        state: 'problem',
        label: name(words.name, problem.message, leads),
      };
}

export function describeAnswers(step: WorkflowStep, { result, statistics, workflow }: CanvasFacts) {
  const taken = result?.steps.find(({ stepId }) => stepId === step.id)?.branch ?? null;
  const isSaved = workflow !== null && findStep(workflow.definition, step.id) !== undefined;
  const counts = statistics?.steps[step.id];
  const answer = (branch: 'yes' | 'no', word: string) => ({
    word,
    count: result === null && isSaved ? formatNumber(counts?.[branch] ?? 0) : undefined,
    isFaded: taken !== null && taken !== branch,
  });
  return { yes: answer('yes', 'Yes'), no: answer('no', 'No') };
}
