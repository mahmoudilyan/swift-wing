import type { WorkflowPlace } from '@swift-wing/shared';
import { createContext, useContext } from 'react';
import type { PointerEvent } from 'react';
import type { StepKind } from '../builder/step-choices.ts';
import type { CanvasFacts } from './describe-canvas-step.ts';

export type Dragged =
  { kind: 'step'; stepId: string } | { kind: 'choice'; choice: StepKind; name: string };

export type Moving = {
  places: ReadonlySet<string>;
  nearest: string | null;
  onChoose: ((place: WorkflowPlace) => void) | undefined;
};

export type Canvas = {
  facts: CanvasFacts;
  canEdit: boolean;
  moving: Moving | null;
  draggedStepId: string | null;
  slot: string | null;
  grab: (item: Dragged) => (event: PointerEvent<HTMLElement>) => void;
};

const CanvasContext = createContext<Canvas | null>(null);

export const CanvasProvider = CanvasContext;

export function useCanvas() {
  const canvas = useContext(CanvasContext);
  if (canvas === null) {
    throw new Error('Steps are shown only on the canvas');
  }
  return canvas;
}
