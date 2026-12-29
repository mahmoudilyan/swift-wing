import type { TregOutcome } from '@swift-wing/enrichment/treg';
import type { PaidAnswer } from './source-budget.ts';

export function readCost(outcome: TregOutcome<unknown>) {
  if ('charge' in outcome) {
    return outcome.charge.micros;
  }
  return outcome.kind === 'unknown_charge' ? null : 0;
}

export function readRetryMs(outcome: TregOutcome<unknown>, usualMs: number) {
  const isInQueue = outcome.kind === 'failed_retryable' && outcome.reason === 'rate_limited';
  return isInQueue ? outcome.retryAfterMs : usualMs;
}

export async function askTreg<Value>(
  ask: () => Promise<TregOutcome<Value>>,
): Promise<PaidAnswer<TregOutcome<Value>>> {
  const first = await ask();
  const answer = first.kind === 'unknown_charge' && first.mayRepeat ? await ask() : first;
  return { answer, costMicros: readCost(answer) };
}
