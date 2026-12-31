import { isStoreField } from '@swift-wing/shared';
import type { ColumnOutput, LookupOutput } from '@swift-wing/shared';
import type { EnrichmentInput } from './usable-inputs.ts';

export type EnrichmentOutput = LookupOutput;

export const websiteEndpointId = 'website';

export const lookupEndpointIds = [
  'crawl4ai.people.email.find',
  'trykitt.people.email.find',
  'quickenrich.people.email.find',
  'tomba.people.email.find',
  'blitzapi.people.phone.find',
  'quickenrich.people.phone.find',
  'aiark.people.phone.find',
  'hunter.domain-finder',
  'getleadsio.companies.enrich',
  'crawl4ai.people.enrich',
  'dropleads.people.enrich',
] as const;
export type LookupEndpointId = (typeof lookupEndpointIds)[number];

export type ProviderStep<EndpointId = LookupEndpointId> = {
  endpointId: EndpointId;
  priceMicros: number;
  accepts: readonly (readonly EnrichmentInput[])[];
};

export const minimumCompanyLength = 3;

export const providerCatalog: Readonly<Record<EnrichmentOutput, readonly ProviderStep[]>> = {
  work_email: [
    {
      endpointId: 'crawl4ai.people.email.find',
      priceMicros: 990,
      accepts: [['linkedin_url'], ['name', 'domain']],
    },
    {
      endpointId: 'trykitt.people.email.find',
      priceMicros: 5000,
      accepts: [['name', 'domain']],
    },
    {
      endpointId: 'quickenrich.people.email.find',
      priceMicros: 4834,
      accepts: [['linkedin_url'], ['name', 'domain']],
    },
    {
      endpointId: 'tomba.people.email.find',
      priceMicros: 8900,
      accepts: [['name', 'domain']],
    },
  ],
  phone_number: [
    {
      endpointId: 'blitzapi.people.phone.find',
      priceMicros: 1000,
      accepts: [['linkedin_url']],
    },
    {
      endpointId: 'quickenrich.people.phone.find',
      priceMicros: 4834,
      accepts: [['linkedin_url'], ['name', 'domain']],
    },
    {
      endpointId: 'aiark.people.phone.find',
      priceMicros: 18_250,
      accepts: [['linkedin_url'], ['name', 'domain']],
    },
  ],
  company_domain: [
    { endpointId: 'hunter.domain-finder', priceMicros: 0, accepts: [['company']] },
    { endpointId: 'getleadsio.companies.enrich', priceMicros: 900, accepts: [['company']] },
  ],
  job_title: [
    {
      endpointId: 'crawl4ai.people.enrich',
      priceMicros: 950,
      accepts: [['linkedin_url'], ['name', 'domain']],
    },
    {
      endpointId: 'dropleads.people.enrich',
      priceMicros: 3600,
      accepts: [['linkedin_url'], ['name', 'domain'], ['name', 'company']],
    },
  ],
};

const knownEndpointIds: ReadonlySet<string> = new Set(lookupEndpointIds);

export function isLookupEndpointId(value: string): value is LookupEndpointId {
  return knownEndpointIds.has(value);
}

const websiteSteps: readonly ProviderStep<typeof websiteEndpointId>[] = [
  { endpointId: websiteEndpointId, priceMicros: 0, accepts: [['domain']] },
];

export function listColumnSteps(output: ColumnOutput) {
  return isStoreField(output) ? websiteSteps : providerCatalog[output];
}

export function totalPriceMicros(output: ColumnOutput) {
  const steps: readonly { priceMicros: number }[] = listColumnSteps(output);
  return steps.reduce((total, { priceMicros }) => total + priceMicros, 0);
}

export function readListPriceMicros(endpointId: LookupEndpointId) {
  const step = Object.values(providerCatalog)
    .flat()
    .find((candidate) => candidate.endpointId === endpointId);
  if (step === undefined) {
    throw new Error(`${endpointId} is not in the provider catalog.`);
  }
  return step.priceMicros;
}
