import { readUsableInputs } from '../../usable-inputs.ts';
import type { EnrichmentInputs } from '../../usable-inputs.ts';

export function toQuickenrichRequest(inputs: EnrichmentInputs): Record<string, string> | null {
  const { linkedin_url, name, domain } = readUsableInputs(inputs);
  if (linkedin_url !== undefined) {
    return { linkedin_url };
  }
  return name === undefined || domain === undefined
    ? null
    : { company_url: domain, first_name: name.first, last_name: name.last };
}
