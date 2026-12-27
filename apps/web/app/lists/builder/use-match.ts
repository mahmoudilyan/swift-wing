import { useEffect, useRef, useState } from 'react';
import { askMatch } from './ask-match.ts';
import type { MatchAnswer, MatchQuestion } from './ask-match.ts';
import type { Match } from './describe-match.ts';

const pauses = { people: 600, leads: 300 } as const;

export type MatchState =
  | { phase: 'counting'; match: Match | null }
  | { phase: 'failed'; message: string | null; ruleId: string | null }
  | { phase: 'idle' }
  | { phase: 'settled'; match: Match };

type Settled = { key: string; answer: MatchAnswer };

export function useMatch(question: MatchQuestion | null): {
  state: MatchState;
  askAgain: () => void;
} {
  const [settled, setSettled] = useState<Settled | null>(null);
  const [latest, setLatest] = useState<{ source: string; match: Match } | null>(null);
  const [round, setRound] = useState(0);
  const asked = useRef<MatchQuestion | null>(question);
  const key = question === null ? null : JSON.stringify([round, question]);

  useEffect(() => {
    asked.current = question;
  });

  useEffect(() => {
    const current = asked.current;
    if (key === null || current === null) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      askMatch(current, controller.signal)
        .catch((): MatchAnswer => ({ problem: null }))
        .then((answer) => {
          if (controller.signal.aborted) {
            return;
          }
          setSettled({ key, answer });
          if ('match' in answer) {
            setLatest({ source: current.source, match: answer.match });
          }
        })
        .catch(console.error);
    }, pauses[current.source]);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  return {
    state: readState({ key, latest, question, settled }),
    askAgain: () => {
      setRound((current) => current + 1);
    },
  };
}

type Known = {
  key: string | null;
  latest: { source: string; match: Match } | null;
  question: MatchQuestion | null;
  settled: Settled | null;
};

function readAnswer(answer: MatchAnswer): MatchState {
  if ('match' in answer) {
    return { phase: 'settled', match: answer.match };
  }
  const { message, ruleId } = answer.problem ?? { message: null, ruleId: null };
  return { phase: 'failed', message, ruleId };
}

function readState({ key, latest, question, settled }: Known): MatchState {
  if (key === null || question === null) {
    return { phase: 'idle' };
  }
  if (settled?.key === key) {
    return readAnswer(settled.answer);
  }
  const isSameSource = latest?.source === question.source;
  return { phase: 'counting', match: isSameSource ? latest.match : null };
}
