import type { WorkflowStep as Step } from '@swift-wing/shared';
import { NewStepSlot, WorkflowStep } from '@swift-wing/ui';
import type { KeyboardEvent } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import { findStepPanel, readPanelStep } from '../builder/panel.ts';
import classes from './canvas.module.css';
import { useCanvas } from './canvas-context.ts';
import { describeCanvasStart, describeCanvasStep } from './describe-canvas-step.ts';

export const panelId = 'workflow-panel';

const directions: Readonly<Record<string, 'up' | 'down'>> = { ArrowUp: 'up', ArrowDown: 'down' };

function describePanel(isSelected: boolean) {
  return { 'aria-expanded': isSelected, ...(isSelected ? { 'aria-controls': panelId } : {}) };
}

export function CanvasStep({ step }: { step: Step }) {
  const { definition, edits, open, panel, statistics } = useBuilderPage();
  const { canEdit, draggedStepId, facts, grab } = useCanvas();
  const { label, ...view } = describeCanvasStep(step, facts);
  const isSelected = readPanelStep(panel) === step.id;
  const canOpen = canEdit || view.state === 'failed';

  function move(event: KeyboardEvent) {
    const direction = event.altKey ? directions[event.key] : undefined;
    if (direction !== undefined && canEdit) {
      event.preventDefault();
      edits.moveBy(step.id, direction);
    }
  }

  return (
    <WorkflowStep
      {...view}
      {...describePanel(isSelected)}
      aria-label={label}
      className={draggedStepId === step.id ? classes['dragged'] : undefined}
      data-step={step.id}
      isSelected={isSelected && view.state !== 'failed'}
      onOpen={
        canOpen
          ? () => {
              open(findStepPanel(step.id, { definition, statistics }));
            }
          : undefined
      }
      onKeyDown={move}
      onPointerDown={canEdit ? grab({ kind: 'step', stepId: step.id }) : undefined}
    />
  );
}

export function CanvasStart() {
  const { open, panel } = useBuilderPage();
  const { canEdit, facts } = useCanvas();
  const described = describeCanvasStart(facts);
  if (described === null) {
    return (
      <div data-step="start">
        <NewStepSlot
          onChoose={() => {
            open({ kind: 'choose-start' });
          }}
        >
          Choose a start
        </NewStepSlot>
      </div>
    );
  }
  const { label, ...view } = described;
  const isSelected = panel?.kind === 'start' || panel?.kind === 'choose-start';
  return (
    <WorkflowStep
      {...view}
      {...describePanel(isSelected)}
      aria-label={label}
      data-step="start"
      isSelected={isSelected}
      onOpen={
        canEdit
          ? () => {
              open({ kind: 'start' });
            }
          : undefined
      }
    />
  );
}
