import { ApplicationFailure } from '@temporalio/activity';

type Outcome<Value> =
  | { kind: 'found'; value: Value }
  | { kind: 'not_found' }
  | { kind: 'failed_retryable'; reason: string; retryAfterMs: number }
  | { kind: 'failed_final'; reason: string; charge: { micros: number } }
  | { kind: 'unknown_charge'; reason: string }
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

function isPaidFor<Value>(outcome: Outcome<Value>) {
  return outcome.kind === 'failed_final' && outcome.charge.micros > 0;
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
    type: 'SearchFailed',
    message: `The search failed: ${reason}`,
    nonRetryable: refusals.includes(reason) || isPaidFor(outcome),
    ...(delayMs > 0 ? { nextRetryDelay: delayMs } : {}),
  });
}
