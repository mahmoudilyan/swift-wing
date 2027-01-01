import { isStoreField } from '@swift-wing/shared';
import type { ColumnOutput, CompanyOutput, LookupOutput } from '@swift-wing/shared';
import type { EnrichmentInput } from './usable-inputs.ts';

export type EnrichmentOutput = CompanyOutput | LookupOutput | 'personal_email';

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
  'crawl4ai.companies.enrich',
  'crawl4ai.instagram.user.profile',
  'crawl4ai.tiktok.user.profile',
  'crawl4ai.google.serp.maps',
  'dataforseo.serp-google-maps-live-advanced',
  'crawl4ai.meta-ads.library.search',
  'quickenrich.people.search',
  'crawl4ai.people.search',
  'leadocean.people.search',
  'aviato.companies.founders',
  'forager.people.email.find.personal',
  'forager.companies.tech_stack',
  'jobspipe.companies.technologies',
] as const;
export type LookupEndpointId = (typeof lookupEndpointIds)[number];

export type ProviderStep<EndpointId = LookupEndpointId> = {
  endpointId: EndpointId;
  priceMicros: number;
  accepts: readonly (readonly EnrichmentInput[])[];
  priceWithoutAnswerMicros?: number;
};

const companyStep = {
  endpointId: 'crawl4ai.companies.enrich',
  priceMicros: 740,
  accepts: [['domain']],
  priceWithoutAnswerMicros: 740,
} as const satisfies ProviderStep;

const founderSteps = [
  { endpointId: 'quickenrich.people.search', priceMicros: 0, accepts: [['domain']] },
  {
    endpointId: 'crawl4ai.people.search',
    priceMicros: 950,
    accepts: [['domain']],
    priceWithoutAnswerMicros: 950,
  },
  {
    endpointId: 'leadocean.people.search',
    priceMicros: 1000,
    accepts: [['domain']],
    priceWithoutAnswerMicros: 1000,
  },
  {
    endpointId: 'aviato.companies.founders',
    priceMicros: 10_000,
    accepts: [['domain']],
    priceWithoutAnswerMicros: 10_000,
  },
] as const satisfies readonly ProviderStep[];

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
  personal_email: [
    {
      endpointId: 'forager.people.email.find.personal',
      priceMicros: 66_650,
      accepts: [['linkedin_url']],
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
  industry: [companyStep],
  company_size: [companyStep],
  instagram_followers: [
    {
      endpointId: 'crawl4ai.instagram.user.profile',
      priceMicros: 940,
      accepts: [['instagram']],
    },
  ],
  tiktok_followers: [
    { endpointId: 'crawl4ai.tiktok.user.profile', priceMicros: 950, accepts: [['tiktok']] },
  ],
  google_rating: [
    {
      endpointId: 'crawl4ai.google.serp.maps',
      priceMicros: 280,
      accepts: [['domain']],
      priceWithoutAnswerMicros: 280,
    },
    {
      endpointId: 'dataforseo.serp-google-maps-live-advanced',
      priceMicros: 2000,
      accepts: [['domain', 'country']],
      priceWithoutAnswerMicros: 2000,
    },
  ],
  meta_ads: [
    {
      endpointId: 'crawl4ai.meta-ads.library.search',
      priceMicros: 1450,
      accepts: [['domain']],
      priceWithoutAnswerMicros: 1450,
    },
  ],
  monthly_visits: [
    {
      endpointId: 'forager.companies.tech_stack',
      priceMicros: 13_330,
      accepts: [['domain']],
      priceWithoutAnswerMicros: 13_330,
    },
  ],
  team_tools: [
    {
      endpointId: 'jobspipe.companies.technologies',
      priceMicros: 5880,
      accepts: [['domain']],
      priceWithoutAnswerMicros: 5880,
    },
  ],
  founder_name: founderSteps,
  founder_linkedin: founderSteps,
};

const sharedEndpointIds: ReadonlySet<string> = new Set(
  [companyStep, ...founderSteps].map(({ endpointId }) => endpointId),
);

export function isSharedByColumns(endpointId: string) {
  return sharedEndpointIds.has(endpointId);
}

const knownEndpointIds: ReadonlySet<string> = new Set(lookupEndpointIds);

export function isLookupEndpointId(value: string): value is LookupEndpointId {
  return knownEndpointIds.has(value);
}

const websiteSteps: readonly ProviderStep<typeof websiteEndpointId>[] = [
  { endpointId: websiteEndpointId, priceMicros: 0, accepts: [['domain']] },
];

export type ColumnStep = ProviderStep<LookupEndpointId | typeof websiteEndpointId>;

export function listColumnSteps(output: ColumnOutput): readonly ColumnStep[] {
  return isStoreField(output) ? websiteSteps : providerCatalog[output];
}

export function totalPriceMicros(steps: readonly Pick<ColumnStep, 'priceMicros'>[]) {
  return steps.reduce((total, { priceMicros }) => total + priceMicros, 0);
}

export function totalWithoutAnswerMicros(
  steps: readonly Pick<ColumnStep, 'priceWithoutAnswerMicros'>[],
) {
  return steps.reduce((total, step) => total + (step.priceWithoutAnswerMicros ?? 0), 0);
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
