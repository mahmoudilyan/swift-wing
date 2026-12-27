import { workflowTestSchema } from '@swift-wing/shared';
import type { WorkflowDefinition, WorkflowTest } from '@swift-wing/shared';
import { useEffect, useState } from 'react';
import { createPoller } from '../../poller.ts';
import type { Refusal } from '../../send-command.ts';
import { readJson } from '../../send-command.ts';
import { sendWorkflowCommand } from '../send-workflow-command.ts';

type TestRun = { id: string; definition: WorkflowDefinition; result: WorkflowTest | null };
type TestedLead = { sheetId: string; rowId: string };

const pollPause = 1000;

export function useTest(workflowId: string | null) {
  const [run, setRun] = useState<TestRun | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const runningId = run !== null && (run.result?.status ?? 'running') === 'running' ? run.id : null;

  useEffect(() => {
    if (runningId === null) {
      return;
    }
    const poller = createPoller({
      readPause: () => pollPause,
      round: async (signal) => {
        const result = await readJson(`/workflows/test/${runningId}`, workflowTestSchema, signal);
        if (result === undefined || signal.aborted) {
          return false;
        }
        setRun((current) => (current?.id === runningId ? { ...current, result } : current));
        return true;
      },
    });
    poller.start();
    void poller.ask();
    return poller.stop;
  }, [runningId]);

  async function start(definition: WorkflowDefinition, lead: TestedLead): Promise<Refusal | null> {
    setIsStarting(true);
    const answer = await sendWorkflowCommand({
      intent: 'test',
      requestId: crypto.randomUUID(),
      workflowId,
      definition,
      ...lead,
    });
    setIsStarting(false);
    if (answer.value === undefined) {
      return answer;
    }
    setRun({ id: answer.value.id, definition, result: null });
    return null;
  }

  return {
    run,
    result: run?.result ?? null,
    isRunning: isStarting || runningId !== null,
    start,
    clear: () => {
      setRun(null);
    },
  };
}
