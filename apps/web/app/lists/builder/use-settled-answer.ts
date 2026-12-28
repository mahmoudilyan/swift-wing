import { useEffect, useRef, useState } from 'react';

type Asking<Question, Answer> = {
  ask: (question: Question, signal: AbortSignal) => Promise<Answer>;
  failure: Answer;
  isKept: (answer: Answer) => boolean;
  pauseMs: number;
};
type Answered<Question, Answer> = { key: string; question: Question; answer: Answer };

export function useSettledAnswer<Question, Answer>(
  question: Question | null,
  asking: Asking<Question, Answer>,
) {
  const [settled, setSettled] = useState<Answered<Question, Answer> | null>(null);
  const [kept, setKept] = useState<Answered<Question, Answer> | null>(null);
  const [round, setRound] = useState(0);
  const latest = useRef({ ...asking, question });
  const key = question === null ? null : JSON.stringify([round, question]);

  useEffect(() => {
    latest.current = { ...asking, question };
  });

  useEffect(() => {
    const { ask, failure, isKept, pauseMs, question: asked } = latest.current;
    if (key === null || asked === null) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      ask(asked, controller.signal)
        .catch(() => failure)
        .then((answer) => {
          if (controller.signal.aborted) {
            return;
          }
          const answered = { key, question: asked, answer };
          setSettled(answered);
          if (isKept(answer)) {
            setKept(answered);
          }
        })
        .catch(console.error);
    }, pauseMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  return {
    settled: settled?.key === key ? settled : null,
    kept,
    askAgain: () => {
      setRound((current) => current + 1);
    },
  };
}
