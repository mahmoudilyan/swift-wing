import { z } from 'zod';
import { readHttpProblem } from '../http.ts';
import type { Problem, ReadProblem } from '../http.ts';

const errorSchema = z.object({
  error: z.object({
    code: z.number(),
    error_subcode: z.number().optional().catch(undefined),
  }),
});

const usageSchema = z.record(
  z.string(),
  z.array(z.object({ estimated_time_to_regain_access: z.number().optional() })),
);

const kindsByCode = new Map<number, Problem['kind']>([
  [1, 'temporary'],
  [2, 'temporary'],
  [3, 'no_permission'],
  [4, 'rate_limited'],
  [10, 'no_permission'],
  [17, 'rate_limited'],
  [100, 'refused'],
  [102, 'signed_out'],
  [190, 'signed_out'],
  [341, 'rate_limited'],
  [368, 'blocked'],
  [613, 'rate_limited'],
  [2650, 'temporary'],
  [2656, 'in_use'],
  [80003, 'rate_limited'],
  [1404163, 'blocked'],
  [1870050, 'no_permission'],
  [1870090, 'terms_not_accepted'],
  [1870092, 'terms_not_accepted'],
]);

const kindsBySubcode = new Map<number, Problem['kind']>([
  [33, 'not_found'],
  [1713092, 'no_permission'],
  [1713228, 'blocked'],
  [1713230, 'blocked'],
  [1713231, 'blocked'],
  [1870034, 'terms_not_accepted'],
  [1870047, 'refused'],
  [1870050, 'no_permission'],
  [1870090, 'terms_not_accepted'],
  [1870092, 'terms_not_accepted'],
]);

const accountOperations = new Set(['createAudience', 'findAudience']);

function chooseKind(operation: string, code: number, subcode: number | undefined) {
  const bySubcode = subcode === undefined ? undefined : kindsBySubcode.get(subcode);
  if (bySubcode === 'not_found' && accountOperations.has(operation)) return 'no_permission';
  if (bySubcode) return bySubcode;
  return code >= 200 && code < 300 ? 'no_permission' : kindsByCode.get(code);
}

function readRegainMs(headers: Headers) {
  const header = headers.get('x-business-use-case-usage');
  if (!header) return undefined;
  try {
    const usage = usageSchema.parse(JSON.parse(header));
    const minutes = Object.values(usage).flatMap((entries) =>
      entries.map((entry) => entry.estimated_time_to_regain_access ?? 0),
    );
    const longest = Math.max(0, ...minutes);
    return longest > 0 ? longest * 60_000 : undefined;
  } catch {
    return undefined;
  }
}

export const readMetaProblem: ReadProblem = ({ operation, answer, now }) => {
  const problem = readHttpProblem(answer, now);
  if (!problem) return undefined;
  const error = errorSchema.safeParse(answer.body).data?.error;
  if (!error) return problem;
  const kind = chooseKind(operation, error.code, error.error_subcode) ?? problem.kind;
  const codes = [error.code, error.error_subcode].filter((code) => code !== undefined);
  return {
    kind,
    platformCode: codes.join('/'),
    retryAfterMs:
      kind === 'rate_limited'
        ? (problem.retryAfterMs ?? readRegainMs(answer.headers))
        : problem.retryAfterMs,
  };
};
