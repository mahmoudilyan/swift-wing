import type { LookupInput } from '@swift-wing/database';
import { isLookupEndpointId, websiteEndpointId } from '@swift-wing/enrichment';
import { hashLookupInput } from '@swift-wing/enrichment/treg';
import type { FoundValue, TregOutcome } from '@swift-wing/enrichment/treg';
import { isStoreField } from '@swift-wing/shared';
import { askWebsite, readWebsiteInput } from './ask-website-activities.ts';
import type { LookupContext } from './lookup-context.ts';

export type LookupSource = {
  inputHash: string | null;
  ask: (lookup: { workspaceId: string; lookupId: string }) => Promise<TregOutcome<FoundValue>>;
};

export function findLookupSource(
  { checkSite, source }: LookupContext,
  { endpointId, inputs, output, priceMicros }: LookupInput,
): LookupSource | undefined {
  if (endpointId === websiteEndpointId && isStoreField(output)) {
    const address = readWebsiteInput(inputs);
    return {
      inputHash: address,
      ask: () => askWebsite(checkSite, { address: address ?? '', field: output }),
    };
  }
  if (!isLookupEndpointId(endpointId) || isStoreField(output)) {
    return undefined;
  }
  return {
    inputHash: hashLookupInput(endpointId, inputs),
    ask: (lookup) =>
      source.treg.lookUp({ ...lookup, endpointId, output, inputs, maximumMicros: priceMicros }),
  };
}
