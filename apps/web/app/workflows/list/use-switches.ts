import type { WorkflowSummary } from '@swift-wing/shared';
import { useState } from 'react';
import { describeOnTheirWay } from '../describe-last-run.ts';
import { sendWorkflowCommand } from '../send-workflow-command.ts';

export type SwitchMessage = { tone: 'plain' | 'failed'; title: string; text?: string };

export function describeFinishing(onTheirWay: number) {
  return `${describeOnTheirWay(onTheirWay).replace(' on ', ' already on ')} will finish.`;
}

export function useSwitches(refresh: () => Promise<void>) {
  const [wanted, setWanted] = useState<Readonly<Record<string, boolean>>>({});
  const [message, setMessage] = useState<SwitchMessage | null>(null);

  async function turn({ id }: WorkflowSummary, enabled: boolean) {
    setWanted((current) => ({ ...current, [id]: enabled }));
    setMessage(null);
    const answer = await sendWorkflowCommand({ intent: 'switch', workflowId: id, enabled });
    if (answer.value === undefined) {
      const [problem] = answer.problems ?? [];
      setMessage(
        problem === undefined
          ? { tone: 'failed', title: answer.error }
          : {
              tone: 'failed',
              title: `${problem.message.replace(/\.$/u, '')}.`,
              text: 'Open the workflow to fix it.',
            },
      );
    } else {
      const { onTheirWay } = answer.value;
      await refresh();
      if (!enabled && onTheirWay > 0) {
        setMessage({ tone: 'plain', title: describeFinishing(onTheirWay) });
      }
    }
    setWanted((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)),
    );
  }

  return {
    message,
    turn,
    show: (workflows: readonly WorkflowSummary[]) =>
      workflows.map((workflow) => ({
        ...workflow,
        enabled: wanted[workflow.id] ?? workflow.enabled,
      })),
  };
}
