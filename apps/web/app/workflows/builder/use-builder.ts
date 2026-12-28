import type {
  WorkflowDefinition,
  WorkflowDetail,
  WorkflowOptions,
  WorkflowProblem,
} from '@swift-wing/shared';
import { useState } from 'react';
import { useClock } from '../../use-clock.ts';
import { findPanelOrigin, readPanelStep } from './panel.ts';
import type { Panel } from './panel.ts';
import { useDraft } from './use-draft.ts';
import type { SavedDefinition } from './use-draft.ts';
import { useFocusTarget } from './use-focus-target.ts';
import type { FocusTarget } from './use-focus-target.ts';
import { useMessage } from './use-message.ts';
import { useOptions } from './use-options.ts';
import { usePanel } from './use-panel.ts';
import { useProblems } from './use-problems.ts';
import { useTest } from './use-test.ts';

export type BuilderInput = {
  workflow: WorkflowDetail | null;
  live: SavedDefinition;
  startName: string;
  startMessage?: string;
  startPanel: Panel | null;
  options: WorkflowOptions;
  loadedAt: string;
  refresh: () => Promise<void>;
};

export type BuilderNotice = { title: string; text?: string; problems?: readonly WorkflowProblem[] };
export type BuilderQuestion =
  | { kind: 'discard' | 'conflict' | 'delete' | 'rename' }
  | { kind: 'remove-step'; stepId: string; count: number };

export function useBuilder(input: BuilderInput) {
  const { live, loadedAt, refresh, startMessage = '', startName, startPanel, workflow } = input;
  const workflowId = workflow?.id ?? null;
  const clock = useClock(loadedAt);
  const { options, reload } = useOptions(input.options);
  const draft = useDraft(live);
  const { definition } = draft;
  const problems = useProblems({ definition, options, now: clock.now });
  const { panel, show } = usePanel(startPanel, definition);
  const setFocus = useFocusTarget();
  const [revealed, setRevealed] = useState(readPanelStep(startPanel));
  const test = useTest(workflowId);
  const [ownName, setOwnName] = useState<string | null>(null);
  const [message, setMessage] = useMessage(startMessage);
  const [notice, setNotice] = useState<BuilderNotice | null>(null);
  const [question, setQuestion] = useState<BuilderQuestion | null>(null);

  function open(next: Panel | null) {
    if (next?.kind !== 'test') {
      test.clear();
    }
    setRevealed((current) => readPanelStep(next) ?? current);
    show(next);
  }

  function focus(target: FocusTarget) {
    if (target.kind === 'step') {
      setRevealed(target.stepId);
    }
    setFocus(target);
  }

  return {
    workflow,
    workflowId,
    name: ownName ?? workflow?.name ?? startName,
    setOwnName,
    isNamed: ownName !== null,
    clock,
    options,
    names: { lists: options.lists, audiences: options.audiences, find: options.find },
    reloadOptions: reload,
    refresh,
    draft,
    definition,
    startList: options.lists.find(({ id }) => id === definition.start?.sheetId),
    statistics: workflow?.statistics ?? null,
    problems,
    panel,
    revealed,
    open,
    close: () => {
      open(null);
      if (panel !== null) {
        focus(findPanelOrigin(panel));
      }
    },
    focus,
    test,
    message,
    say: setMessage,
    notice,
    setNotice,
    question,
    ask: setQuestion,
    edit: (next: WorkflowDefinition, words = '') => {
      draft.replace(next);
      setMessage(words);
    },
  };
}

export type BuilderState = ReturnType<typeof useBuilder>;
