import { readUsableInputs } from './usable-inputs.ts';
import type { EnrichmentInput, EnrichmentInputs } from './usable-inputs.ts';
import { isCompanyOutput, isStoreField } from '@swift-wing/shared';
import type { ColumnOutput } from '@swift-wing/shared';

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

export type PreparedInput = 'domain' | 'instagram' | 'tiktok';

const profileInputs: Partial<Record<ColumnOutput, 'instagram' | 'tiktok'>> = {
  instagram_followers: 'instagram',
  tiktok_followers: 'tiktok',
};

export function findInputToPrepare(
  output: ColumnOutput,
  inputs: EnrichmentInputs,
): PreparedInput | null {
  const usable = readUsableInputs(inputs);
  const profile = profileInputs[output];
  if (profile !== undefined) {
    return usable[profile] === undefined && usable.domain !== undefined ? profile : null;
  }
  const isFixed =
    output === 'company_domain' ||
    output === 'personal_email' ||
    isStoreField(output) ||
    isCompanyOutput(output);
  return !isFixed && inputs.company !== undefined && usable.domain === undefined ? 'domain' : null;
}

function findMissingCompanyInput(output: ColumnOutput, inputs: EnrichmentInputs) {
  const isKnown = readUsableInputs(inputs).domain !== undefined;
  const further = profileInputs[output] ?? (output === 'google_rating' ? 'country' : 'domain');
  return isKnown ? further : 'domain';
}

export function findMissingInput(output: ColumnOutput, inputs: EnrichmentInputs): EnrichmentInput {
  if (isStoreField(output)) {
    return 'domain';
  }
  if (isCompanyOutput(output)) {
    return findMissingCompanyInput(output, inputs);
  }
  if (output === 'personal_email') {
    return 'linkedin_url';
  }
  const usable = readUsableInputs(inputs);
  if (output !== 'company_domain' && usable.name === undefined) {
    return 'name';
  }
  if (usable.domain !== undefined && output !== 'company_domain') {
    return 'linkedin_url';
  }
  return usable.company === undefined || output === 'company_domain' ? 'company' : 'domain';
}
