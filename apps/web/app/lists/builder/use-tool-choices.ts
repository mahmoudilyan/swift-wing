import { errorSchema, normaliseToolText, toolChoicesSchema } from '@swift-wing/shared';
import type { ToolChoices } from '@swift-wing/shared';
import { z } from 'zod';
import { useSettledAnswer } from './use-settled-answer.ts';

type Tools = Extract<ToolChoices, { status: 'done' }>['tools'];
export type ToolLookup =
  { phase: 'failed' | 'idle' | 'looking'; tools: Tools } | { phase: 'found'; tools: Tools };

const answerSchema = z.union([z.object({ value: toolChoicesSchema }), errorSchema]);
const pauseMs = 250;

async function askOnce(text: string, signal: AbortSignal) {
  const response = await fetch(`/lists/new/tools?${new URLSearchParams({ text }).toString()}`, {
    signal,
  });
  const answer: unknown = await response.json();
  return answerSchema.parse(answer);
}

async function askTools(text: string, signal: AbortSignal): Promise<Tools | null> {
  let answer = await askOnce(text, signal);
  while ('value' in answer && answer.value.status === 'counting') {
    answer = await askOnce(text, signal);
  }
  return 'value' in answer && answer.value.status === 'done' ? answer.value.tools : null;
}

export function useToolChoices(typed: string): ToolLookup {
  const text = normaliseToolText(typed);
  const { settled } = useSettledAnswer<string, Tools | null>(text === '' ? null : text, {
    ask: askTools,
    failure: null,
    isKept: () => false,
    pauseMs,
  });
  if (text === '') {
    return { phase: 'idle', tools: [] };
  }
  if (settled === null) {
    return { phase: 'looking', tools: [] };
  }
  return settled.answer === null
    ? { phase: 'failed', tools: [] }
    : { phase: 'found', tools: settled.answer };
}
