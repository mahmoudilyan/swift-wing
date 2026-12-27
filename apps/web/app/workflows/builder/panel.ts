import { findStep, listPlaces } from '@swift-wing/shared';
import type { WorkflowDefinition, WorkflowPlace, WorkflowStatistics } from '@swift-wing/shared';
import { writePlaceKey } from '../describe-place.ts';
import type { FocusTarget } from './use-focus-target.ts';

export type Panel =
  | { kind: 'choose-start' | 'start' | 'test' }
  | { kind: 'add'; place: WorkflowPlace }
  | { kind: 'step' | 'failures' | 'move'; stepId: string };

type StepFacts = { definition: WorkflowDefinition; statistics: WorkflowStatistics | null };

export function writePanelKey(panel: Panel) {
  return 'stepId' in panel ? `${panel.kind}:${panel.stepId}` : panel.kind;
}

export function findStepPanel(
  stepId: string | null,
  { definition, statistics }: StepFacts,
): Panel | null {
  if (stepId === null || findStep(definition, stepId) === undefined) {
    return null;
  }
  const hasFailed = (statistics?.steps[stepId]?.failed ?? 0) > 0;
  return { kind: hasFailed ? 'failures' : 'step', stepId };
}

export function fitPanel(panel: Panel | null, definition: WorkflowDefinition): Panel | null {
  if (panel === null) {
    return null;
  }
  if (panel.kind === 'start' && definition.start === null) {
    return { kind: 'choose-start' };
  }
  if (panel.kind === 'add') {
    const key = writePlaceKey(panel.place);
    return listPlaces(definition).some((place) => writePlaceKey(place) === key) ? panel : null;
  }
  return 'stepId' in panel && findStep(definition, panel.stepId) === undefined ? null : panel;
}

export function readPanelStep(panel: Panel | null) {
  return panel?.kind === 'step' || panel?.kind === 'failures' ? panel.stepId : null;
}

export function findPanelOrigin(panel: Panel): FocusTarget {
  switch (panel.kind) {
    case 'choose-start':
    case 'start':
      return { kind: 'start' };
    case 'test':
      return { kind: 'test' };
    case 'add':
      return { kind: 'place', key: writePlaceKey(panel.place) };
    case 'step':
    case 'failures':
    case 'move':
      return { kind: 'step', stepId: panel.stepId };
  }
}
