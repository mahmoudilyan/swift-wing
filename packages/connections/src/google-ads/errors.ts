import { z } from 'zod';
import { readHttpProblem } from '../http.ts';
import type { Problem, ReadProblem } from '../http.ts';

const detailSchema = z.object({
  reason: z.string().optional().catch(undefined),
  metadata: z.record(z.string(), z.string()).optional().catch(undefined),
  fieldViolations: z
    .array(z.object({ reason: z.string().optional() }))
    .optional()
    .catch(undefined),
  errors: z
    .array(z.object({ errorCode: z.record(z.string(), z.string()).optional() }))
    .optional()
    .catch(undefined),
});

const apiErrorSchema = z.object({
  error: z.object({
    status: z.string().optional(),
    details: z.array(detailSchema).optional().catch(undefined),
  }),
});

const oauthErrorSchema = z.object({ error: z.string() });

export const notAdsUserCode = 'NOT_ADS_USER';

const kindsByReason = new Map<string, Problem['kind']>([
  ['ADVERTISER_NOT_ALLOWLISTED_FOR_UPLOADED_DATA', 'not_eligible'],
  ['NOT_ALLOWLISTED', 'not_eligible'],
  ['ADVERTISER_TOS_NOT_ACCEPTED', 'terms_not_accepted'],
  ['USER_LIST_TYPE_NOT_SUPPORTED_FOR_ACCOUNT', 'not_eligible'],
  ['TERMS_AND_CONDITIONS_NOT_SIGNED', 'terms_not_accepted'],
  ['CUSTOMER_NOT_ENABLED', 'account_closed'],
  ['CUSTOMER_NOT_FOUND', 'not_found'],
  [notAdsUserCode, 'no_permission'],
  ['INVALID_USER_LIST_ID', 'not_found'],
  ['DESTINATION_TOO_RECENTLY_CREATED', 'rate_limited'],
  ['NOT_FOUND', 'not_found'],
  ['UNAUTHENTICATED', 'signed_out'],
  ['PERMISSION_DENIED', 'no_permission'],
  ['RESOURCE_EXHAUSTED', 'rate_limited'],
  ['ABORTED', 'temporary'],
  ['DEADLINE_EXCEEDED', 'temporary'],
  ['INTERNAL', 'temporary'],
  ['INTERNAL_ERROR', 'temporary'],
  ['UNAVAILABLE', 'temporary'],
]);

const hourMs = 60 * 60_000;
const pacificClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  hourCycle: 'h23',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

function readPacificTimeMs(moment: Date) {
  const parts = new Map(pacificClock.formatToParts(moment).map(({ type, value }) => [type, value]));
  const read = (name: 'hour' | 'minute' | 'second') => Number(parts.get(name));
  return (read('hour') * 60 + read('minute')) * 60_000 + read('second') * 1000;
}

export function countMsToPacificMidnight(now: Date) {
  const remaining = 24 * hourMs - readPacificTimeMs(now);
  const landsAt = readPacificTimeMs(new Date(now.getTime() + remaining));
  if (landsAt === 0) return remaining;
  return landsAt > 12 * hourMs ? remaining + (24 * hourMs - landsAt) : remaining - landsAt;
}

type ErrorDetails = z.output<typeof detailSchema>[];

function listReasons(details: ErrorDetails) {
  return details.flatMap((detail) => [
    ...(detail.fieldViolations ?? []).map((violation) => violation.reason),
    ...(detail.errors ?? []).flatMap((error) => Object.values(error.errorCode ?? {})),
    detail.reason,
  ]);
}

function chooseReason(reasons: readonly (string | undefined)[]) {
  const named = reasons.filter((reason) => reason !== undefined);
  const known = named.find((reason) => kindsByReason.has(reason));
  const specific = named.find((reason) => reason !== 'INVALID_ARGUMENT');
  return known ?? specific ?? named[0];
}

function readWaitMs(reason: string | undefined, details: ErrorDetails, now: Date) {
  if (reason === 'DESTINATION_TOO_RECENTLY_CREATED') return 60_000;
  const isDaily = details.some((detail) => detail.metadata?.['quota_limit']?.includes('PerDay'));
  return isDaily ? countMsToPacificMidnight(now) : undefined;
}

function readOAuthProblem(operation: string, code: string, problem: Problem): Problem {
  const isEnded = code === 'invalid_grant' && operation === 'refresh';
  const isRevoked = code === 'invalid_token' && operation === 'revoke';
  if (isEnded || isRevoked) return { kind: 'signed_out', platformCode: code };
  const isSignIn = operation === 'refresh' || operation === 'exchangeCode';
  const kind = isSignIn && problem.kind === 'signed_out' ? 'refused' : problem.kind;
  return { ...problem, kind, platformCode: code };
}

export const readGoogleProblem: ReadProblem = ({ operation, answer, now }) => {
  const problem = readHttpProblem(answer, now);
  if (!problem) return undefined;
  const oauthError = oauthErrorSchema.safeParse(answer.body).data;
  if (oauthError) return readOAuthProblem(operation, oauthError.error, problem);
  const error = apiErrorSchema.safeParse(answer.body).data?.error;
  if (!error) return problem;
  const details = error.details ?? [];
  const reason = chooseReason([...listReasons(details), error.status]);
  return {
    kind: kindsByReason.get(reason ?? '') ?? problem.kind,
    platformCode: reason,
    retryAfterMs: problem.retryAfterMs ?? readWaitMs(reason, details, now),
  };
};
