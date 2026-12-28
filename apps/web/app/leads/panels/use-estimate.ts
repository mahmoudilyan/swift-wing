import type { LeadSelection, RunEstimate, RunGroups } from '@swift-wing/shared';
import { useEffect, useState } from 'react';
import type { Answer } from '../../send-command.ts';
import { sendListCommand } from '../store/list-api.ts';

type EstimateRequest = {
  listId: string;
  columnId: string;
  selection: LeadSelection;
  include: RunGroups;
};

type Estimated = { request: string; answer: Answer<RunEstimate> };

export function useEstimate({ columnId, include, listId, selection }: EstimateRequest) {
  const [estimated, setEstimated] = useState<Estimated | null>(null);
  const [attempt, setAttempt] = useState(0);
  const request = JSON.stringify({ columnId, include, selection });

  useEffect(() => {
    const controller = new AbortController();
    void sendListCommand(
      listId,
      { intent: 'estimate', columnId, include, selection },
      controller.signal,
    ).then((answer) => {
      if (!controller.signal.aborted) {
        setEstimated({ request: `${attempt} ${request}`, answer });
      }
    });
    return () => {
      controller.abort();
    };
  }, [attempt, columnId, include, listId, request, selection]);

  return {
    estimate: estimated?.answer.value,
    problem: estimated?.answer.error ?? null,
    isLoading: estimated?.request !== `${attempt} ${request}`,
    reload: () => {
      setAttempt((count) => count + 1);
    },
  };
}
