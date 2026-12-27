import { findStep } from '@swift-wing/shared';
import { useBuilderPage } from '../builder/builder-context.ts';
import { writePanelKey } from '../builder/panel.ts';
import type { Panel } from '../builder/panel.ts';
import type { Canvas } from '../canvas/canvas-context.ts';
import { panelId } from '../canvas/canvas-steps.tsx';
import { AddStepPanel } from './add-step-panel.tsx';
import classes from './builder-panel.module.css';
import { FailuresPanel } from './failures-panel.tsx';
import { ChooseStartPanel, StartPanel } from './start-panels.tsx';
import { MovePanel, StepPanel } from './step-panel.tsx';
import { TestPanel } from './test-panel.tsx';

type PanelProps = { panel: Panel; grab: Canvas['grab'] };

function StepPanels({ kind, stepId }: Extract<Panel, { stepId: string }>) {
  const { definition, workflowId } = useBuilderPage();
  const step = findStep(definition, stepId);
  if (step === undefined) {
    return null;
  }
  if (kind === 'move') {
    return <MovePanel step={step} />;
  }
  return kind === 'failures' && workflowId !== null ? (
    <FailuresPanel step={step} workflowId={workflowId} />
  ) : (
    <StepPanel step={step} />
  );
}

function ShownPanel({ grab, panel }: PanelProps) {
  const { start } = useBuilderPage().definition;
  switch (panel.kind) {
    case 'choose-start':
      return <ChooseStartPanel />;
    case 'start':
      return start !== null && <StartPanel start={start} />;
    case 'add':
      return <AddStepPanel place={panel.place} grab={grab} />;
    case 'test':
      return <TestPanel />;
    case 'step':
    case 'failures':
    case 'move':
      return <StepPanels {...panel} />;
  }
}

export function BuilderPanel({ grab }: { grab: Canvas['grab'] }) {
  const { panel } = useBuilderPage();
  if (panel === null) {
    return null;
  }
  return (
    <div
      key={writePanelKey(panel)}
      id={panelId}
      className={classes['root']}
      data-needs-editing={panel.kind === 'failures' ? undefined : true}
    >
      <ShownPanel panel={panel} grab={grab} />
    </div>
  );
}
