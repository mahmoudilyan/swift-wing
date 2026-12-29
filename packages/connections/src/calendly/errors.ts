import { z } from 'zod';
import { readHttpProblem } from '../http.ts';
import type { PlatformAnswer, Problem, ReadProblem } from '../http.ts';

const errorSchema = z.object({ error: z.string().optional().catch(undefined) });
const signInOperations = new Set(['exchangeCode', 'refresh']);

function readResetMs({ headers }: PlatformAnswer) {
  const seconds = headers.get('x-ratelimit-reset')?.trim() ?? '';
  return /^\d+$/.test(seconds) ? Number(seconds) * 1000 : undefined;
}

function chooseKind(operation: string, code: string | undefined, { kind }: Problem) {
  if (!signInOperations.has(operation)) return kind;
  if (operation === 'refresh' && code === 'invalid_grant') return 'signed_out';
  return kind === 'signed_out' ? 'refused' : kind;
}

export const readCalendlyProblem: ReadProblem = ({ operation, answer, now }) => {
  const problem = readHttpProblem(answer, now);
  if (!problem) return undefined;
  const code = errorSchema.safeParse(answer.body).data?.error;
  return {
    kind: chooseKind(operation, code, problem),
    platformCode: code,
    retryAfterMs: problem.retryAfterMs ?? (answer.status === 429 ? readResetMs(answer) : undefined),
  };
};
