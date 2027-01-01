import { errorSchema, leadPreviewSchema, searchPreviewSchema } from '@swift-wing/shared';
import type { LeadPreview, RuleGroup, SearchPreview } from '@swift-wing/shared';
import { z } from 'zod';
import type { Match } from './describe-match.ts';

export type MatchQuestion =
  | { source: 'leads'; rules: RuleGroup }
  | {
      source: 'people';
      rules: RuleGroup;
      leaveOutKnown: boolean;
      leaveOutDoNotContact: boolean;
    };

export type MatchAnswer =
  { match: Match } | { problem: { message: string; ruleId: string | null } | null };

const answerSchema = z.union([
  z.object({ value: z.union([searchPreviewSchema, leadPreviewSchema]) }),
  errorSchema,
]);

const shownProblems = ['rule_refused', 'search_not_set_up', 'too_many_tools'];
const busyPause = 5000;

function wait(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('The question changed', 'AbortError'));
      },
      { once: true },
    );
  });
}

async function send(parameters: URLSearchParams, init: RequestInit) {
  const response = await fetch(`/lists/new/preview?${parameters.toString()}`, init);
  const answer: unknown = await response.json();
  return answerSchema.parse(answer);
}

function readPreview(value: LeadPreview | SearchPreview): MatchAnswer {
  if ('totalCount' in value) {
    return { match: { ...value, companyCount: null } };
  }
  return value.status === 'done' ? { match: { ...value, totalCount: null } } : { problem: null };
}

type SentAnswer = z.output<typeof answerSchema>;

function findCounting(answer: SentAnswer) {
  if (!('value' in answer) || !('status' in answer.value)) {
    return null;
  }
  return answer.value.status === 'counting' ? answer.value.id : null;
}

function readAnswer(answer: SentAnswer): MatchAnswer {
  if ('value' in answer) {
    return readPreview(answer.value);
  }
  const { code = '', error, ruleId = null } = answer;
  return { problem: shownProblems.includes(code) ? { message: error, ruleId } : null };
}

async function start({ source, ...question }: MatchQuestion, signal: AbortSignal) {
  const ask = () =>
    send(new URLSearchParams({ source }), {
      method: 'POST',
      body: JSON.stringify(question),
      headers: { 'content-type': 'application/json' },
      signal,
    });
  const answer = await ask();
  if ('error' in answer && answer.code === 'too_many_searches') {
    await wait(busyPause, signal);
    return ask();
  }
  return answer;
}

export async function askMatch(question: MatchQuestion, signal: AbortSignal): Promise<MatchAnswer> {
  let answer = await start(question, signal);
  for (let search = findCounting(answer); search !== null; search = findCounting(answer)) {
    const parameters = new URLSearchParams({ search });
    if (question.source === 'people') {
      parameters.set('leaveOutKnown', String(question.leaveOutKnown));
      parameters.set('leaveOutDoNotContact', String(question.leaveOutDoNotContact));
    }
    answer = await send(parameters, { signal });
  }
  return readAnswer(answer);
}
