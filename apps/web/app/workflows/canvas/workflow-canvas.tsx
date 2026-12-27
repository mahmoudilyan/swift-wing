import { describeStep, findStep, listPlaces } from '@swift-wing/shared';
import type { WorkflowPlace } from '@swift-wing/shared';
import { WorkflowStep } from '@swift-wing/ui';
import type { ReactNode, RefObject } from 'react';
import { useBuilderPage } from '../builder/builder-context.ts';
import { useCanEdit } from '../builder/use-can-edit.ts';
import { writePlaceKey } from '../describe-place.ts';
import { findStepLook } from '../step-looks.ts';
import classes from './canvas.module.css';
import { CanvasProvider } from './canvas-context.ts';
import type { Canvas, Dragged, Moving } from './canvas-context.ts';
import { NarrowCanvas } from './narrow-canvas.tsx';
import type { Drag } from './use-step-drag.ts';
import { WideCanvas } from './wide-canvas.tsx';

type WorkflowCanvasProps = {
  root: RefObject<HTMLDivElement | null>;
  drag: Drag<Dragged> | null;
  grab: Canvas['grab'];
  children?: ReactNode;
};

function useMoving(drag: Drag<Dragged> | null): Moving | null {
  const { definition, edits, panel } = useBuilderPage();
  const listKeys = (stepId?: string) =>
    new Set(listPlaces(definition, stepId).map((place) => writePlaceKey(place)));
  if (drag !== null) {
    const { item, nearest } = drag;
    const places = listKeys(item.kind === 'step' ? item.stepId : undefined);
    return { places, nearest, onChoose: undefined };
  }
  if (panel?.kind !== 'move') {
    return null;
  }
  const { stepId } = panel;
  return {
    places: listKeys(stepId),
    nearest: null,
    onChoose: (place: WorkflowPlace) => {
      edits.moveTo(stepId, place);
    },
  };
}

function Ghost({ drag }: { drag: Drag<Dragged> }) {
  const { definition, names } = useBuilderPage();
  const { item, left, top, width } = drag;
  const step = item.kind === 'step' ? findStep(definition, item.stepId) : undefined;
  if (item.kind === 'choice') {
    return (
      <div aria-hidden="true" className={classes['ghost']} style={{ left, top, width }}>
        <WorkflowStep icon="plus" name={item.name} note="New step" />
      </div>
    );
  }
  return (
    step !== undefined && (
      <div aria-hidden="true" className={classes['ghost']} style={{ left, top, width }}>
        <WorkflowStep {...findStepLook(step)} {...describeStep(step, names)} />
      </div>
    )
  );
}

export function WorkflowCanvas({ children, drag, grab, root }: WorkflowCanvasProps) {
  const builder = useBuilderPage();
  const { definition, names, panel, problems, statistics, test, workflow } = builder;
  const canEdit = useCanEdit();
  const moving = useMoving(drag);
  const canvas: Canvas = {
    facts: { definition, names, problems, statistics, workflow, result: test.result },
    canEdit,
    moving,
    draggedStepId: drag?.item.kind === 'step' ? drag.item.stepId : null,
    slot: panel?.kind === 'add' ? writePlaceKey(panel.place) : null,
    grab,
  };
  return (
    <div
      ref={root}
      className={classes['root']}
      data-dragging={drag === null ? undefined : true}
      data-moving={moving === null ? undefined : true}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && panel?.kind === 'move') {
          builder.close();
        }
      }}
    >
      <CanvasProvider value={canvas}>
        <div className={classes['sheet']}>
          <WideCanvas />
          <NarrowCanvas />
        </div>
      </CanvasProvider>
      {drag !== null && <Ghost drag={drag} />}
      {children}
    </div>
  );
}
