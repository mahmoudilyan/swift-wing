import { askMatch } from './ask-match.ts';
import type { MatchAnswer, MatchQuestion } from './ask-match.ts';
import type { Match } from './describe-match.ts';
import { useSettledAnswer } from './use-settled-answer.ts';

const pauses = { people: 600, leads: 300 } as const;

export type MatchState =
  | { phase: 'counting'; match: Match | null }
  | { phase: 'failed'; message: string | null; ruleId: string | null }
  | { phase: 'idle' }
  | { phase: 'settled'; match: Match };

type Answered = { question: MatchQuestion; answer: MatchAnswer } | null;

export function useMatch(question: MatchQuestion | null): {
  state: MatchState;
  askAgain: () => void;
} {
  const { askAgain, kept, settled } = useSettledAnswer(question, {
    ask: askMatch,
    failure: { problem: null },
    isKept: (answer) => 'match' in answer,
    pauseMs: pauses[question?.source ?? 'people'],
  });
  return { state: readState({ kept, question, settled }), askAgain };
}

type Known = { kept: Answered; question: MatchQuestion | null; settled: Answered };

function readAnswer(answer: MatchAnswer): MatchState {
  if ('match' in answer) {
    return { phase: 'settled', match: answer.match };
  }
  const { message, ruleId } = answer.problem ?? { message: null, ruleId: null };
  return { phase: 'failed', message, ruleId };
}

function readState({ kept, question, settled }: Known): MatchState {
  if (question === null) {
    return { phase: 'idle' };
  }
  if (settled !== null) {
    return readAnswer(settled.answer);
  }
  const isSameSource = kept?.question.source === question.source;
  return {
    phase: 'counting',
    match: isSameSource && 'match' in kept.answer ? kept.answer.match : null,
  };
}
