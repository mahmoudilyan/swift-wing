import { describeStep, findStep, listPlaces } from '@swift-wing/shared';
import { Icon, IconButton, Notice, Page } from '@swift-wing/ui';
import { useRef } from 'react';
import { useCreditsAfter } from '../../shell/workspace-summary.tsx';
import type { Dragged } from '../canvas/canvas-context.ts';
import { useStepDrag } from '../canvas/use-step-drag.ts';
import { WorkflowCanvas } from '../canvas/workflow-canvas.tsx';
import { writePlaceKey } from '../describe-place.ts';
import { describeMonth, describeStatusBar } from '../describe-status-bar.ts';
import { BuilderPanel } from '../panels/builder-panel.tsx';
import { BuilderBar, BuilderButtons, WorkflowSwitch } from './builder-bar.tsx';
import { BuilderProvider, useBuilderPage } from './builder-context.ts';
import type { Builder } from './builder-context.ts';
import { BuilderDialogs } from './builder-dialogs.tsx';
import { BuilderStatus } from './builder-status.tsx';
import classes from './builder.module.css';
import { useBuilder } from './use-builder.ts';
import type { BuilderInput } from './use-builder.ts';
import { useCanEdit } from './use-can-edit.ts';
import { useLeaveGuard } from './use-leave-guard.ts';
import { useStepEdits } from './use-step-edits.ts';
import { useWorkflowActions } from './use-workflow-actions.ts';

function BuilderNotice() {
  const { actions, definition, names, notice, setNotice } = useBuilderPage();
  if (notice === null) {
    return null;
  }
  const nameStep = (stepId: string | null) => {
    const step = stepId === null ? undefined : findStep(definition, stepId);
    return step === undefined ? 'The start' : describeStep(step, names).name;
  };
  return (
    <Notice
      isAnnounced
      title={notice.title}
      action={
        <IconButton
          icon="cross"
          label="Dismiss"
          onClick={() => {
            setNotice(null);
          }}
        />
      }
    >
      {notice.problems === undefined ? (
        notice.text
      ) : (
        <span className={classes['problems']}>
          {notice.problems.map((problem) => (
            <button
              key={`${problem.stepId ?? 'start'}-${problem.field}`}
              type="button"
              className={classes['problem']}
              onClick={() => {
                actions.openProblem(problem);
              }}
            >
              {`${nameStep(problem.stepId)}: ${problem.message}`}
            </button>
          ))}
        </span>
      )}
    </Notice>
  );
}

function PhoneState() {
  const { clock, names, open, workflow } = useBuilderPage();
  const canEdit = useCanEdit();
  const failed = workflow === null ? undefined : findFailedStep(workflow);
  const failure =
    workflow?.state.kind === 'failed' ? describeStatusBar({ workflow, names, clock }) : undefined;
  return (
    <div className={classes['phoneState']}>
      <div className={classes['phoneLine']}>
        <span>{workflow === null ? 'Not saved yet' : describeMonth(workflow.statistics)}</span>
        <WorkflowSwitch />
      </div>
      {canEdit && (
        <div className={classes['phoneButtons']}>
          <BuilderButtons />
        </div>
      )}
      {failure !== undefined && failed !== undefined && (
        <button
          type="button"
          className={classes['phoneFailure']}
          onClick={() => {
            open({ kind: 'failures', stepId: failed });
          }}
        >
          <Icon name="failed" />
          <span className={classes['phoneWords']}>
            <span className={classes['stateTitle']}>{failure.title}</span>
            <span>{failure.text}</span>
          </span>
          <Icon name="chevron-right" />
        </button>
      )}
    </div>
  );
}

function findFailedStep({ state, statistics }: NonNullable<Builder['workflow']>) {
  const [counted] = Object.entries(statistics.steps).filter(([, { failed }]) => failed > 0);
  return state.failedStepId ?? counted?.[0];
}

function describeSpending({ statistics, test }: Pick<Builder, 'statistics' | 'test'>) {
  return `${statistics?.creditMicros ?? 0} ${test.result?.creditMicros ?? 0}`;
}

export function BuilderPage(input: BuilderInput) {
  const state = useBuilder(input);
  useCreditsAfter(describeSpending(state));
  const { blocker, leaveFreely } = useLeaveGuard(state.draft.isChanged || state.isNamed);
  const edits = useStepEdits(state);
  const actions = useWorkflowActions(state, leaveFreely);
  const builder: Builder = { ...state, edits, actions };
  const root = useRef<HTMLDivElement>(null);
  const { drag, grab } = useStepDrag<Dragged>({
    canvas: root,
    onDrop: (item, key) => {
      const movingId = item.kind === 'step' ? item.stepId : undefined;
      const place = listPlaces(state.definition, movingId).find(
        (candidate) => writePlaceKey(candidate) === key,
      );
      if (place !== undefined && item.kind === 'step') {
        edits.moveTo(item.stepId, place);
      } else if (place !== undefined && item.kind === 'choice') {
        edits.addStep(item.choice, place);
      }
    },
  });
  return (
    <BuilderProvider value={builder}>
      <Page isFilled>
        <BuilderBar />
        <PhoneState />
        <BuilderNotice />
        <div className={classes['body']}>
          <WorkflowCanvas root={root} drag={drag} grab={grab}>
            <p role="status" className={classes['message']}>
              {state.message}
            </p>
          </WorkflowCanvas>
          <BuilderPanel grab={grab} />
        </div>
        <BuilderStatus />
        <BuilderDialogs blocker={blocker} />
      </Page>
    </BuilderProvider>
  );
}
