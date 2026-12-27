import { ApplicationFailure } from '@temporalio/activity';

type Outcome<Value> =
  | { kind: 'found'; value: Value }
  | { kind: 'not_found' }
  | { kind: 'failed_retryable'; reason: string; retryAfterMs: number }
  | { kind: 'failed_final' | 'unknown_charge'; reason: string }
  | { kind: 'account_problem'; reason: string; retryAt: Date | null };

const refusals: readonly string[] = ['rejected', 'missing_input'];

function readDelay<Value>(outcome: Outcome<Value>, now: Date) {
  if (outcome.kind === 'failed_retryable') {
    return outcome.retryAfterMs;
  }
  return outcome.kind === 'account_problem' && outcome.retryAt !== null
    ? outcome.retryAt.getTime() - now.getTime()
    : 0;
}

export function readSearchOutcome<Value>(
  outcome: Outcome<Value>,
  { now, longestDelayMs }: { now: Date; longestDelayMs: number },
): Value {
  if (outcome.kind === 'found') {
    return outcome.value;
  }
  const reason = outcome.kind === 'not_found' ? 'not_found' : outcome.reason;
  const delayMs = Math.min(readDelay(outcome, now), longestDelayMs);
  throw ApplicationFailure.create({
    type: 'PeopleSearchFailed',
    message: `The people search failed: ${reason}`,
    nonRetryable: refusals.includes(reason),
    ...(delayMs > 0 ? { nextRetryDelay: delayMs } : {}),
  });
}
