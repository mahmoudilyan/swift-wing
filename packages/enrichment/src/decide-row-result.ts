import { readUsableInputs } from './usable-inputs.ts';
import type { EnrichmentInput, EnrichmentInputs } from './usable-inputs.ts';
import type { EnrichmentOutput } from './provider-catalog.ts';

export type RowAttempt = { outcome: string | null; reason: string | null };
export type RowStatus = 'found' | 'not_found' | 'error' | 'skipped';

export const sourceUnavailable = 'source_unavailable';
const answeredOutcomes: ReadonlySet<string | null> = new Set([
  'not_found',
  'rejected',
  'opted_out',
]);

export function decideRowStatus(attempts: readonly RowAttempt[]): RowStatus {
  const failures = attempts.filter(({ outcome }) => outcome === 'failed');
  if (attempts.some(({ outcome }) => outcome === 'accepted')) {
    return 'found';
  }
  if (failures.some(({ reason }) => reason !== sourceUnavailable)) {
    return 'error';
  }
  if (attempts.some(({ outcome }) => answeredOutcomes.has(outcome))) {
    return 'not_found';
  }
  return failures.length > 0 ? 'error' : 'skipped';
}

export function findMissingInput(
  output: EnrichmentOutput,
  inputs: EnrichmentInputs,
): EnrichmentInput {
  const usable = readUsableInputs(inputs);
  if (output !== 'company_domain' && usable.name === undefined) {
    return 'name';
  }
  if (usable.domain !== undefined && output !== 'company_domain') {
    return 'linkedin_url';
  }
  return usable.company === undefined || output === 'company_domain' ? 'company' : 'domain';
}
