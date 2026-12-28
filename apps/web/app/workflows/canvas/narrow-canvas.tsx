import { listSteps } from '@swift-wing/shared';
import type { WorkflowPath, WorkflowStep } from '@swift-wing/shared';
import { SegmentedControl, StepLink } from '@swift-wing/ui';
import { Fragment, useState } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import classes from './canvas.module.css';
import { useCanvas } from './canvas-context.ts';
import { CanvasStart, CanvasStep } from './canvas-steps.tsx';
import { describeAnswers } from './describe-canvas-step.ts';
import { PlaceLink } from './place-link.tsx';

type Branch = 'yes' | 'no';
type Choices = { revealed: string | null; branches: Readonly<Record<string, Branch>> };
type PathProps = {
  steps: readonly WorkflowStep[];
  path: WorkflowPath;
  branchOf: (step: WorkflowStep) => Branch;
  onChoose: (stepId: string, branch: Branch) => void;
};

function useBranches() {
  const { revealed } = useBuilderPage();
  const [choices, setChoices] = useState<Choices>({ revealed, branches: {} });
  if (choices.revealed !== revealed) {
    setChoices({ revealed, branches: {} });
  }
  return {
    branchOf: (step: WorkflowStep): Branch => {
      const isRevealedInNo =
        step.type === 'if_else' &&
        listSteps({ steps: step.no }).some((it) => it.step.id === revealed);
      return choices.branches[step.id] ?? (isRevealedInNo ? 'no' : 'yes');
    },
    onChoose: (stepId: string, branch: Branch) => {
      setChoices(({ branches }) => ({ revealed, branches: { ...branches, [stepId]: branch } }));
    },
  };
}

function Answers({
  branchOf,
  onChoose,
  step,
}: Pick<PathProps, 'branchOf' | 'onChoose'> & { step: WorkflowStep }) {
  const { facts } = useCanvas();
  const answers = describeAnswers(step, facts);
  if (step.type !== 'if_else') {
    return null;
  }
  const branch = branchOf(step);
  return (
    <>
      <StepLink />
      <SegmentedControl
        isWide
        label="Which way"
        value={branch}
        onChange={(chosen) => {
          onChoose(step.id, chosen === 'no' ? 'no' : 'yes');
        }}
        options={(['yes', 'no'] as const).map((value) => {
          const { count, word } = answers[value];
          return { value, label: count === undefined ? word : `${word}, ${count}` };
        })}
      />
      <ol role="list" aria-label={answers[branch].word} className={classes['path']}>
        <PathSteps
          steps={step[branch]}
          path={{ parentId: step.id, branch }}
          branchOf={branchOf}
          onChoose={onChoose}
        />
      </ol>
    </>
  );
}

function PathSteps({ branchOf, onChoose, path, steps }: PathProps) {
  const { canEdit } = useCanvas();
  return (
    <>
      {(steps.length > 0 || canEdit) && (
        <li>
          <PlaceLink place={{ ...path, index: 0 }} />
        </li>
      )}
      {steps.map((step, index) => {
        const isLast = index === steps.length - 1;
        return (
          <li key={step.id}>
            <CanvasStep step={step} />
            {step.type === 'if_else' ? (
              <Answers step={step} branchOf={branchOf} onChoose={onChoose} />
            ) : (
              <Fragment>
                {(!isLast || canEdit) && <PlaceLink place={{ ...path, index: index + 1 }} />}
              </Fragment>
            )}
          </li>
        );
      })}
    </>
  );
}

export function NarrowCanvas() {
  const { definition } = useBuilderPage();
  const branches = useBranches();
  return (
    <ol role="list" aria-label="Steps" className={`${classes['path']} ${classes['narrow']}`}>
      <li>
        <CanvasStart />
      </li>
      {definition.start !== null && (
        <PathSteps steps={definition.steps} path={{ parentId: null, branch: null }} {...branches} />
      )}
    </ol>
  );
}
