import type { WorkflowDefinition } from '@swift-wing/shared';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { fitPanel, readPanelStep } from './panel.ts';
import type { Panel } from './panel.ts';

export function usePanel(initial: Panel | null, definition: WorkflowDefinition) {
  const [panel, setPanel] = useState(initial);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  function show(next: Panel | null) {
    setPanel(next);
    const stepId = readPanelStep(next);
    if (searchParams.get('step') === stepId) {
      return;
    }
    const changed = new URLSearchParams(searchParams);
    if (stepId === null) {
      changed.delete('step');
    } else {
      changed.set('step', stepId);
    }
    void navigate(
      { search: changed.toString() },
      { replace: true, preventScrollReset: true, defaultShouldRevalidate: false },
    );
  }

  return { panel: fitPanel(panel, definition), show };
}
