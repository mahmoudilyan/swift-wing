import type { RunAction, RunSummary } from '@swift-wing/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Answer } from '../send-command.ts';
import { sendToRuns } from './send-run-command.ts';

type Attempt = (acceptRepeatCharge: boolean) => Promise<readonly Answer<unknown>[]>;

export type RunQuestion =
  | { kind: 'end'; runs: readonly RunSummary[] }
  | { kind: 'raise_limit'; runs: readonly RunSummary[]; listId: string }
  | { kind: 'repeat'; count: number; accept: () => Promise<string | null> };

export type RunControls = {
  question: RunQuestion | null;
  close: () => void;
  isBusy: (action: Pick<RunAction, 'runIds'>) => boolean;
  press: (action: RunAction, runs: readonly RunSummary[], listId: string) => void;
  retry: (attempt: Attempt) => Promise<void>;
  onChanged: () => Promise<void>;
};

type RunControlsOptions = {
  onChanged: () => Promise<void>;
  onProblem: (problem: string) => void;
};

function countRepeats(answers: readonly Answer<unknown>[]) {
  return answers
    .filter((answer) => answer.error !== undefined)
    .filter(({ code }) => code === 'may_charge_again')
    .reduce((total, { count = 1 }) => total + count, 0);
}

function findProblem(answers: readonly Answer<unknown>[]) {
  return answers.find(({ error }) => error !== undefined)?.error ?? null;
}

export function useRunControls({ onChanged, onProblem }: RunControlsOptions): RunControls {
  const navigate = useNavigate();
  const [question, setQuestion] = useState<RunQuestion | null>(null);
  const [busyIds, setBusyIds] = useState<readonly string[]>([]);

  async function retry(attempt: Attempt) {
    const answers = await attempt(false);
    await onChanged();
    const count = countRepeats(answers);
    const problem = findProblem(answers);
    if (count > 0) {
      const accept = async () => {
        const repeated = findProblem(await attempt(true));
        await onChanged();
        return repeated;
      };
      setQuestion({ kind: 'repeat', count, accept });
    } else if (problem !== null) {
      onProblem(problem);
    }
  }

  async function change(intent: 'pause' | 'resume', runIds: readonly string[]) {
    const problem = findProblem(await sendToRuns(runIds, { intent }));
    await onChanged();
    if (problem !== null) {
      onProblem(problem);
    }
  }

  async function keepBusy(runIds: readonly string[], work: Promise<void>) {
    setBusyIds((ids) => [...ids, ...runIds]);
    await work;
    setBusyIds((ids) => ids.filter((id) => !runIds.includes(id)));
  }

  return {
    question,
    close: () => {
      setQuestion(null);
    },
    isBusy: ({ runIds }) => runIds.some((id) => busyIds.includes(id)),
    press: ({ kind, runIds }, runs, listId) => {
      const chosen = runs.filter(({ id }) => runIds.includes(id));
      switch (kind) {
        case 'pause':
        case 'resume':
          void keepBusy(runIds, change(kind, runIds));
          break;
        case 'retry':
          void keepBusy(
            runIds,
            retry((acceptRepeatCharge) =>
              sendToRuns(runIds, { intent: 'retry', acceptRepeatCharge }),
            ),
          );
          break;
        case 'end':
          setQuestion({ kind, runs: chosen });
          break;
        case 'raise_limit':
          setQuestion({ kind, runs: chosen, listId });
          break;
        case 'buy_credits':
          void navigate('/settings/plan/buy');
          break;
      }
    },
    retry,
    onChanged,
  };
}
