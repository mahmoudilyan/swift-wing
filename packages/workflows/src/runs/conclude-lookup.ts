import { findLookup, saveAttemptOutcome } from '@swift-wing/database';
import type { AttemptOutcome, Database, Lookup } from '@swift-wing/database';
import type { StepInput, StepResult } from './run-steps.ts';

type Conclusion = { outcome: AttemptOutcome; reason?: string };

const endingOutcomes: readonly AttemptOutcome[] = ['accepted', 'opted_out'];

function readAnswer({ failureReason, status, verification }: Lookup, requireVerified: boolean) {
  if (status === 'found') {
    const isAccepted = !requireVerified || verification === 'verified';
    return isAccepted ? 'accepted' : 'rejected';
  }
  if (status === 'not_found') {
    return failureReason === 'rejected' ? 'rejected' : 'not_found';
  }
  return failureReason === 'opted_out' ? 'opted_out' : 'failed';
}

function concludeFrom(lookup: Lookup, requireVerified: boolean): Conclusion {
  const outcome = readAnswer(lookup, requireVerified);
  return outcome === 'failed'
    ? { outcome, reason: lookup.failureReason ?? 'source_error' }
    : { outcome };
}

export async function concludeLookup(
  database: Database,
  step: StepInput,
  { lookupId, requireVerified }: { lookupId: string; requireVerified: boolean },
): Promise<StepResult> {
  const { runId, workspaceId } = step;
  const lookup = await findLookup(database, { workspaceId, runId, lookupId });
  if (lookup === undefined || ['waiting', 'in_progress'].includes(lookup.status)) {
    return { kind: 'wait', milliseconds: 500 };
  }
  const conclusion = concludeFrom(lookup, requireVerified);
  await saveAttemptOutcome(database, { ...step, ...conclusion });
  return { kind: endingOutcomes.includes(conclusion.outcome) ? 'ended' : 'next' };
}
