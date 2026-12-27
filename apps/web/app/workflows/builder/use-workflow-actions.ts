import type { WorkflowProblem } from '@swift-wing/shared';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { formatCount } from '../../format-count.ts';
import type { Refusal } from '../../send-command.ts';
import { describeOnTheirWay } from '../describe-last-run.ts';
import { describeFinishing } from '../list/use-switches.ts';
import { sendWorkflowCommand } from '../send-workflow-command.ts';
import type { BuilderState } from './use-builder.ts';

const mainStart = { parentId: null, branch: null, index: 0 } as const;

type CreateRequest = { text: string; requestId: string };

function describeSaved(onTheirWay: number) {
  if (onTheirWay === 0) {
    return 'Saved.';
  }
  const verb = onTheirWay === 1 ? 'finishes' : 'finish';
  return `Saved. ${describeOnTheirWay(onTheirWay)} ${verb} on the old version.`;
}

export function useWorkflowActions(builder: BuilderState, leaveFreely: () => void) {
  const { ask, close, definition, draft, focus, name, open, problems, refresh } = builder;
  const { reloadOptions, say, setNotice, setOwnName, test, workflowId } = builder;
  const navigate = useNavigate();
  const [isSaving, setIsSaving] = useState(false);
  const [wanted, setWanted] = useState<boolean | null>(null);
  const creation = useRef<CreateRequest>(null);

  function openProblem({ field, message, stepId }: WorkflowProblem) {
    if (stepId !== null) {
      open({ kind: 'step', stepId });
    } else if (field === 'type') {
      open({ kind: 'choose-start' });
    } else if (field === 'steps') {
      open(definition.steps.length === 0 ? { kind: 'add', place: mainStart } : null);
      setNotice({ title: message });
    } else {
      open({ kind: 'start' });
    }
    focus({ kind: 'field', name: field });
  }

  function showProblems(found: readonly WorkflowProblem[]) {
    const [first] = found;
    if (first !== undefined) {
      problems.check(found);
      openProblem(first);
    }
  }

  function showRefusal({ code, error, problems: found = [] }: Refusal) {
    if (code === 'changed') {
      ask({ kind: 'conflict' });
    } else if (found.length > 0) {
      void reloadOptions();
      showProblems(found);
    } else {
      setNotice({ title: error });
    }
  }

  function checkBeforeSending() {
    const blocking = problems.problems.filter(({ blocks }) => blocks === 'save');
    setNotice(null);
    say('');
    showProblems(blocking);
    return blocking.length === 0;
  }

  async function create() {
    const text = JSON.stringify({ name, definition });
    const isSameRequest = creation.current?.text === text;
    const requestId = isSameRequest ? creation.current?.requestId : undefined;
    creation.current = { text, requestId: requestId ?? crypto.randomUUID() };
    const answer = await sendWorkflowCommand({
      intent: 'create',
      requestId: creation.current.requestId,
      name,
      definition,
    });
    if (answer.value === undefined) {
      showRefusal(answer);
      return;
    }
    leaveFreely();
    await navigate(`/workflows/${answer.value.id}`, {
      replace: true,
      state: { message: "Saved. Turn it on when you're ready." },
    });
  }

  async function update(id: string) {
    const answer = await sendWorkflowCommand({
      intent: 'save',
      workflowId: id,
      baseVersion: draft.base.version,
      definition,
    });
    if (answer.value === undefined) {
      showRefusal(answer);
      return;
    }
    const { onTheirWay, version } = answer.value;
    draft.keepSaved({ version, definition });
    problems.forget();
    say(describeSaved(onTheirWay));
    await refresh();
  }

  async function change(answer: ReturnType<typeof sendWorkflowCommand<'rename' | 'switch'>>) {
    const settled = await answer;
    if (settled.value !== undefined) {
      await refresh();
    }
    return settled;
  }

  async function turn(id: string, enabled: boolean) {
    setWanted(enabled);
    setNotice(null);
    say('');
    const answer = await change(sendWorkflowCommand({ intent: 'switch', workflowId: id, enabled }));
    if (answer.value === undefined) {
      showRefusal(answer);
      if (answer.problems !== undefined) {
        const title = "This workflow can't be turned on yet.";
        setNotice({ title, problems: answer.problems });
      }
    } else if (!enabled && answer.value.onTheirWay > 0) {
      say(describeFinishing(answer.value.onTheirWay));
    }
    setWanted(null);
  }

  return {
    isSaving,
    isOn: wanted ?? builder.workflow?.enabled ?? false,
    openProblem,
    save: async () => {
      if (checkBeforeSending()) {
        setIsSaving(true);
        await (workflowId === null ? create() : update(workflowId));
        setIsSaving(false);
      }
    },
    turn: (enabled: boolean) => {
      if (workflowId !== null) {
        void turn(workflowId, enabled);
      }
    },
    rename: async (next: string) => {
      if (workflowId === null) {
        setOwnName(next);
        return null;
      }
      setOwnName(next);
      const answer = await change(
        sendWorkflowCommand({ intent: 'rename', workflowId, name: next }),
      );
      setOwnName(null);
      return answer.error ?? null;
    },
    remove: async () => {
      if (workflowId !== null) {
        const answer = await sendWorkflowCommand({ intent: 'delete', workflowId });
        if (answer.error !== undefined) {
          return answer.error;
        }
      }
      leaveFreely();
      await navigate('/workflows', { replace: true });
      return null;
    },
    runTest: async (lead: { sheetId: string; rowId: string }) => {
      if (checkBeforeSending()) {
        const refusal = await test.start(definition, lead);
        if (refusal !== null) {
          showRefusal(refusal);
        }
      }
    },
    sendAgain: async (stepId: string) => {
      if (workflowId === null) {
        return null;
      }
      const { version } = draft.base;
      const answer = await sendWorkflowCommand({
        intent: 'send-again',
        workflowId,
        stepId,
        version,
      });
      if (answer.value === undefined) {
        return answer.error;
      }
      const { sent } = answer.value;
      await refresh();
      close();
      say(`${formatCount(sent, 'lead')} ${sent === 1 ? 'is on its' : 'are on their'} way again.`);
      return null;
    },
  };
}

export type WorkflowActions = ReturnType<typeof useWorkflowActions>;
