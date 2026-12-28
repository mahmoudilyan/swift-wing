import { findWorkflowProblems } from '@swift-wing/shared';
import type { WorkflowDefinition, WorkflowOptions, WorkflowProblem } from '@swift-wing/shared';
import { useState } from 'react';

type Refused = { definition: WorkflowDefinition; problems: readonly WorkflowProblem[] };
type ProblemsInput = { definition: WorkflowDefinition; options: WorkflowOptions; now: Date };

const startKey = 'start';

function isKnown(problems: readonly WorkflowProblem[], { field, stepId }: WorkflowProblem) {
  return problems.some((problem) => problem.stepId === stepId && problem.field === field);
}

export function useProblems({ definition, now, options }: ProblemsInput) {
  const [refused, setRefused] = useState<Refused | null>(null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const found = findWorkflowProblems(definition, { ...options, now });
  const added =
    refused?.definition === definition
      ? refused.problems.filter((problem) => !isKnown(found, problem))
      : [];
  const problems = [...found, ...added];

  return {
    problems,
    findOf: (stepId: string | null) =>
      problems.filter((problem) => problem.stepId === stepId && problem.field !== 'steps'),
    errorOf: (stepId: string | null, field: string) =>
      checked.has(stepId ?? startKey)
        ? problems.find((problem) => problem.stepId === stepId && problem.field === field)?.message
        : undefined,
    check: (shown: readonly WorkflowProblem[]) => {
      setChecked(new Set(shown.map(({ stepId }) => stepId ?? startKey)));
      setRefused({ definition, problems: shown });
    },
    forget: () => {
      setChecked(new Set());
      setRefused(null);
    },
  };
}
