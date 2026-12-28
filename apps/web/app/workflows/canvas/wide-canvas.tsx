import type { WorkflowPath, WorkflowStep } from '@swift-wing/shared';
import { StepFork } from '@swift-wing/ui';
import type { CSSProperties, ReactNode } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import classes from './canvas.module.css';
import { useCanvas } from './canvas-context.ts';
import { CanvasStart, CanvasStep } from './canvas-steps.tsx';
import { describeAnswers } from './describe-canvas-step.ts';
import { columnGap, columnWidth, layOutPath } from './lay-out-path.ts';
import type { PathLayout } from './lay-out-path.ts';
import { PlaceLink } from './place-link.tsx';

const mainPath: WorkflowPath = { parentId: null, branch: null };

function toRem(pixels: number) {
  return `${pixels / 16}rem`;
}

type ColumnStyle = CSSProperties & { '--column-left': string };

function placeColumn({ center }: PathLayout): ColumnStyle {
  return { '--column-left': toRem(center - columnWidth / 2) };
}

type PathProps = {
  steps: readonly WorkflowStep[];
  path: WorkflowPath;
  layout: PathLayout;
  isFaded?: boolean;
};

function Fork({ layout, step }: { step: WorkflowStep; layout: PathLayout }) {
  const { facts } = useCanvas();
  const { fork, width } = layout;
  if (step.type !== 'if_else' || fork === null) {
    return null;
  }
  const answers = describeAnswers(step, facts);
  return (
    <>
      <div aria-hidden="true">
        <StepFork
          yes={answers.yes}
          no={answers.no}
          width={width}
          yesCenter={fork.yesCenter}
          noCenter={fork.noCenter}
        />
      </div>
      <div className={classes['branches']} style={{ gap: toRem(columnGap) }}>
        {(['yes', 'no'] as const).map((branch) => (
          <ol
            key={branch}
            role="list"
            aria-label={[answers[branch].word, answers[branch].count].filter(Boolean).join(', ')}
            className={classes['path']}
            style={{ width: toRem(fork[branch].width) }}
          >
            <PathSteps
              steps={step[branch]}
              path={{ parentId: step.id, branch }}
              layout={fork[branch]}
              isFaded={answers[branch].isFaded}
            />
          </ol>
        ))}
      </div>
    </>
  );
}

function Column({ children, layout }: { layout: PathLayout; children: ReactNode }) {
  return (
    <div className={classes['column']} style={placeColumn(layout)}>
      {children}
    </div>
  );
}

function PathSteps({ isFaded = false, layout, path, steps }: PathProps) {
  return (
    <>
      {path.parentId !== null && (
        <li className={classes['first']}>
          <Column layout={layout}>
            <PlaceLink
              place={{ ...path, index: 0 }}
              isAfterFork
              isBeforeStep={steps.length > 0}
              isFaded={isFaded}
            />
          </Column>
        </li>
      )}
      {steps.map((step, index) => (
        <li key={step.id}>
          <Column layout={layout}>
            <CanvasStep step={step} />
            {step.type !== 'if_else' && (
              <PlaceLink place={{ ...path, index: index + 1 }} isFaded={isFaded} />
            )}
          </Column>
          <Fork step={step} layout={layout} />
        </li>
      ))}
    </>
  );
}

export function WideCanvas() {
  const { definition } = useBuilderPage();
  const layout = layOutPath(definition.steps);
  return (
    <ol
      role="list"
      aria-label="Steps"
      className={`${classes['path']} ${classes['wide']}`}
      style={{ width: toRem(layout.width) }}
    >
      <li>
        <Column layout={layout}>
          <CanvasStart />
          {definition.start !== null && <PlaceLink place={{ ...mainPath, index: 0 }} />}
        </Column>
      </li>
      <PathSteps steps={definition.steps} path={mainPath} layout={layout} />
    </ol>
  );
}
