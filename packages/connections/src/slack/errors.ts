import { z } from 'zod';
import { readHttpProblem, readRetryAfterMs } from '../http.ts';
import type { Problem, ReadProblem } from '../http.ts';

const answerSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
});

const kindsByCode = new Map<string, Problem['kind']>([
  ['account_inactive', 'signed_out'],
  ['invalid_auth', 'signed_out'],
  ['not_authed', 'signed_out'],
  ['token_expired', 'signed_out'],
  ['token_revoked', 'signed_out'],
  ['message_limit_exceeded', 'rate_limited'],
  ['rate_limited', 'rate_limited'],
  ['ratelimited', 'rate_limited'],
  ['channel_not_found', 'not_found'],
  ['is_archived', 'not_found'],
  ['not_in_channel', 'not_found'],
  ['access_denied', 'no_permission'],
  ['accesslimited', 'no_permission'],
  ['app_access_restricted', 'no_permission'],
  ['ekm_access_denied', 'no_permission'],
  ['missing_scope', 'no_permission'],
  ['no_permission', 'no_permission'],
  ['not_allowed_token_type', 'no_permission'],
  ['restricted_action', 'no_permission'],
  ['restricted_action_read_only_channel', 'no_permission'],
  ['restricted_action_thread_only_channel', 'no_permission'],
  ['team_access_not_granted', 'no_permission'],
  ['fatal_error', 'temporary'],
  ['internal_error', 'temporary'],
  ['org_login_required', 'temporary'],
  ['request_timeout', 'temporary'],
  ['service_unavailable', 'temporary'],
  ['team_added_to_org', 'temporary'],
]);

const endedRefreshCodes = new Set(['invalid_grant', 'invalid_refresh_token']);
const appKeyOperations = new Set(['exchangeCode', 'refresh']);

function chooseKind(operation: string, code: string): Problem['kind'] {
  if (operation === 'refresh' && endedRefreshCodes.has(code)) return 'signed_out';
  if (appKeyOperations.has(operation) && (code === 'invalid_auth' || code === 'not_authed')) {
    return 'refused';
  }
  return kindsByCode.get(code) ?? 'refused';
}

export const readSlackProblem: ReadProblem = ({ operation, answer, now }) => {
  const parsed = answerSchema.safeParse(answer.body).data;
  const code = parsed?.ok === false ? parsed.error : undefined;
  if (code === undefined) return readHttpProblem(answer, now);
  return {
    kind: answer.status === 429 ? 'rate_limited' : chooseKind(operation, code),
    platformCode: code,
    retryAfterMs: readRetryAfterMs(answer.headers, now),
  };
};
