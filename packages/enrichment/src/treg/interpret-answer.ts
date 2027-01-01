import { noCharge, noTrace } from './outcomes.ts';
import type { CallReader, Charge, TregOutcome } from './outcomes.ts';
import { isTregRefusal, readCharge, readCode, readRefusalBody, readTrace } from './read-headers.ts';
import { findRefusalRule } from './refusal-codes.ts';
import type { RefusalRule } from './refusal-codes.ts';
import type { NoAnswer, TregAnswer } from './send-request.ts';

export type AnswerLost = { kind: 'answer_lost'; tregCallId: string | null };
type Failure = TregOutcome<never>;

const second = 1000;
const unreachableWaitMs = 30 * second;
const throttledWaitMs = 3 * second;
const providerFailedWaitMs = 5 * second;
const shortestWaitMs = second / 2;
const longestWaitMs = 15 * 60 * second;
const defaultWaitMs = {
  busy: 5 * second,
  rate_limited: 15 * second,
  still_running: 2 * second,
} as const;

function findNextDay(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

function readWaitMs(answer: TregAnswer, reason: keyof typeof defaultWaitMs) {
  const header = answer.headers.get('Retry-After')?.trim() ?? '';
  const seconds = /^\d+(\.\d+)?$/.test(header)
    ? Number(header)
    : readRefusalBody(answer.body).retry_after_s;
  const wait = seconds === null || seconds === undefined ? defaultWaitMs[reason] : seconds * second;
  const bounded = Math.min(Math.max(wait, shortestWaitMs), longestWaitMs);
  return Math.round(bounded * (1 + Math.random() * 0.2));
}

function readResetTime(answer: TregAnswer, now: Date) {
  const time = Date.parse(readRefusalBody(answer.body).resets_at ?? '');
  return Number.isNaN(time) ? findNextDay(now) : new Date(time);
}

function readRetryTime(
  { reason }: Extract<RefusalRule, { kind: 'account' }>,
  answer: TregAnswer,
  now: Date,
) {
  if (reason === 'daily_cap') {
    return readResetTime(answer, now);
  }
  return reason === 'workspace_cap' ? findNextDay(now) : null;
}

function interpretNoAnswer({ kind }: NoAnswer, isFree: boolean): Failure {
  if (kind === 'unreachable') {
    return {
      kind: 'failed_retryable',
      reason: 'unreachable',
      retryAfterMs: unreachableWaitMs,
      countsAsSend: false,
      trace: noTrace,
    };
  }
  return isFree
    ? {
        kind: 'failed_retryable',
        reason: 'provider_failed',
        retryAfterMs: providerFailedWaitMs,
        countsAsSend: true,
        trace: noTrace,
      }
    : { kind: 'unknown_charge', reason: kind, mayRepeat: true, trace: noTrace };
}

function interpretRefusal(answer: TregAnswer, now: Date): Failure | AnswerLost {
  const trace = readTrace(answer);
  const rule = findRefusalRule(answer.status, readCode(answer));
  switch (rule.kind) {
    case 'answer_lost':
      return {
        kind: 'answer_lost',
        tregCallId: readRefusalBody(answer.body).call_id ?? trace.tregCallId,
      };
    case 'account':
      return {
        kind: 'account_problem',
        scope: rule.scope,
        reason: rule.reason,
        retryAt: readRetryTime(rule, answer, now),
        trace,
      };
    case 'final':
      return {
        kind: 'failed_final',
        reason: rule.reason,
        charge: readCharge(answer) ?? noCharge,
        trace,
      };
    case 'wait_until_tomorrow':
      return {
        kind: 'failed_retryable',
        reason: 'rate_limited',
        retryAfterMs: findNextDay(now).getTime() - now.getTime(),
        countsAsSend: false,
        trace,
      };
    case 'wait':
      return {
        kind: 'failed_retryable',
        reason: rule.reason,
        retryAfterMs: readWaitMs(answer, rule.reason),
        countsAsSend: false,
        trace,
      };
  }
}

export function interpretBody<Value>(
  answer: TregAnswer,
  reader: CallReader<Value>,
  charge: Charge,
): TregOutcome<Value> {
  const trace = readTrace(answer);
  const reading =
    answer.body.kind === 'json'
      ? reader.read(answer.body.value)
      : ({ kind: 'unreadable' } as const);
  if (reading.kind === 'found') {
    return { kind: 'found', value: reading.value, charge, trace };
  }
  if (reading.kind === 'not_found' && reading.facts !== undefined) {
    return { kind: 'not_found', charge, trace, facts: reading.facts };
  }
  if (reading.kind === 'not_found' || answer.headers.get('X-Treg-Result-State') === 'empty') {
    return { kind: 'not_found', charge, trace };
  }
  const reason = reading.kind === 'rejected' ? 'rejected' : 'answer_unreadable';
  return { kind: 'failed_final', reason, charge, trace };
}

function interpretProviderFailure(answer: TregAnswer, isFree: boolean): Failure {
  const trace = readTrace(answer);
  if (isFree) {
    return {
      kind: 'failed_retryable',
      reason: 'provider_failed',
      retryAfterMs: providerFailedWaitMs,
      countsAsSend: true,
      trace,
    };
  }
  const charge = readCharge(answer);
  return charge === null
    ? { kind: 'unknown_charge', reason: 'cost_missing', mayRepeat: false, trace }
    : { kind: 'failed_final', reason: 'provider_failed', charge, trace };
}

function isMiss(answer: TregAnswer, missStatuses: readonly number[]) {
  const isBadRequestWithoutCharge = readCharge(answer)?.micros === 0;
  return (
    missStatuses.includes(answer.status) && (answer.status !== 400 || isBadRequestWithoutCharge)
  );
}

function interpretProvider<Value>(
  answer: TregAnswer,
  reader: CallReader<Value>,
  maximumMicros: number,
): TregOutcome<Value> {
  const trace = readTrace(answer);
  const knownCharge = readCharge(answer);
  const wasCharged = knownCharge !== null && knownCharge.micros > 0;
  if (reader.throttleStatuses.includes(answer.status) && !wasCharged) {
    return {
      kind: 'failed_retryable',
      reason: 'provider_throttled',
      retryAfterMs: throttledWaitMs,
      countsAsSend: true,
      trace,
    };
  }
  const charge = knownCharge ?? { micros: maximumMicros, source: 'assumed' };
  if (isMiss(answer, reader.missStatuses)) {
    return { kind: 'not_found', charge, trace };
  }
  return answer.status >= 200 && answer.status < 300
    ? interpretBody(answer, reader, charge)
    : interpretProviderFailure(answer, reader.isFree);
}

export function interpretAnswer<Value>(
  answer: TregAnswer | NoAnswer,
  reader: CallReader<Value>,
  maximumMicros: number,
  now: Date,
): TregOutcome<Value> | AnswerLost {
  if (answer.kind !== 'answer') {
    return interpretNoAnswer(answer, reader.isFree);
  }
  return isTregRefusal(answer)
    ? interpretRefusal(answer, now)
    : interpretProvider(answer, reader, maximumMicros);
}
