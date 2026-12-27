import { z } from 'zod';
import { readHttpProblem } from '../http.ts';
import type { Problem, ReadProblem } from '../http.ts';

const errorSchema = z.object({
  code: z.string().optional().catch(undefined),
  serviceErrorCode: z.number().optional().catch(undefined),
  error: z.string().optional().catch(undefined),
  error_description: z.string().optional().catch(undefined),
});

const endedRefreshToken = /invalid, expired or revoked/i;

function readSignInKind(operation: string, facts: z.output<typeof errorSchema>): Problem['kind'] {
  const text = `${facts.error ?? ''} ${facts.error_description ?? ''}`;
  const isEnded = facts.error === 'invalid_grant' || endedRefreshToken.test(text);
  return operation === 'refresh' && isEnded ? 'signed_out' : 'refused';
}

function chooseKind(
  operation: string,
  status: number,
  facts: z.output<typeof errorSchema>,
  problem: Problem,
): Problem['kind'] {
  if (facts.code === 'SEGMENT_LIMIT_EXCEEDED') return 'too_many_audiences';
  if (operation === 'deleteAudience' && status === 400) return 'in_use';
  const isClientProblem = status >= 400 && status < 500 && status !== 429;
  const isSignIn = operation === 'refresh' || operation === 'exchangeCode';
  return isSignIn && isClientProblem ? readSignInKind(operation, facts) : problem.kind;
}

export const readLinkedinProblem: ReadProblem = ({ operation, answer, now }) => {
  const problem = readHttpProblem(answer, now);
  if (!problem) return undefined;
  const facts = errorSchema.safeParse(answer.body).data ?? {};
  return {
    ...problem,
    kind: chooseKind(operation, answer.status, facts, problem),
    platformCode: facts.code ?? facts.serviceErrorCode?.toString() ?? facts.error,
  };
};
