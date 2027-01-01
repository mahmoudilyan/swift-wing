import { createHash } from 'node:crypto';
import type { LookupEndpointId } from '../provider-catalog.ts';
import type { EnrichmentInputs } from '../usable-inputs.ts';
import { lookupAdapters } from './adapters/index.ts';

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export function tokenFingerprint(token: string) {
  return hash(token).slice(0, 16);
}

export function hashLookupInput(endpointId: LookupEndpointId, inputs: EnrichmentInputs) {
  const request = lookupAdapters[endpointId].toRequest(inputs);
  if (request === null) {
    return null;
  }
  const [parameters] = Array.isArray(request) ? request : [request];
  const pairs = Object.entries(parameters).sort(([left], [right]) => (left < right ? -1 : 1));
  return hash(JSON.stringify([endpointId, pairs]));
}
