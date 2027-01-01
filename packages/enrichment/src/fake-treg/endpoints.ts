import { isLookupEndpointId, readListPriceMicros } from '../provider-catalog.ts';
import type { LookupEndpointId } from '../provider-catalog.ts';
import { newsPriceMicros, roundsPriceMicros } from '../funding-query.ts';
import { webPagePriceMicros } from '../job-query.ts';
import { companySearchId } from '../treg/company-search.ts';
import { fundingEventsId } from '../treg/funding-events.ts';
import { newsSearchId } from '../treg/funding-news.ts';
import { jobCountId, jobSearchId } from '../treg/job-posts.ts';
import { toolCompaniesId, toolNamesId } from '../treg/tool-companies.ts';
import { pageReaderId } from '../treg/web-page.ts';
import { toolCompanyCostMicros } from '../tool-query.ts';

export const placeSearchId = 'dataforseo.serp-google-maps-live-advanced';
export type EmailCheckId =
  'millionphones.people.email.verify' | 'millionverifier.people.email.verify';
export type SearchId = 'dropleads.people.search' | 'dropleads.people.search.count';
export type SignalSourceId = typeof jobSearchId | typeof jobCountId | typeof pageReaderId;
export type ToolSourceId = typeof toolCompaniesId | typeof toolNamesId;
export type FundingSourceId = typeof newsSearchId | typeof fundingEventsId;
const storeSourceIds = [
  'crawl4ai.companies.enrich',
  'crawl4ai.instagram.user.profile',
  'crawl4ai.tiktok.user.profile',
  'crawl4ai.google.serp.maps',
  placeSearchId,
  'crawl4ai.meta-ads.library.search',
  'forager.companies.tech_stack',
  'jobspipe.companies.technologies',
] as const;
const ownerSourceIds = [
  'quickenrich.people.search',
  'crawl4ai.people.search',
  'leadocean.people.search',
  'aviato.companies.founders',
  'forager.people.email.find.personal',
] as const;
export type StoreSourceId = (typeof storeSourceIds)[number];
export type OwnerSourceId = (typeof ownerSourceIds)[number];
export type SampleEndpointId =
  | LookupEndpointId
  | EmailCheckId
  | SearchId
  | SignalSourceId
  | FundingSourceId
  | ToolSourceId
  | typeof companySearchId;
export type Parameters = Readonly<Record<string, unknown>>;

type Endpoint = {
  method: 'GET' | 'POST';
  accepts: readonly (readonly string[])[];
  optional?: readonly string[];
};

const crawl4ai: Endpoint = { method: 'GET', accepts: [['linkedin'], ['name', 'domain']] };
const quickenrich: Endpoint = {
  method: 'GET',
  accepts: [['linkedin_url'], ['company_url', 'first_name', 'last_name']],
};

const endpoints: Readonly<Record<SampleEndpointId, Endpoint>> = {
  'crawl4ai.people.email.find': crawl4ai,
  'trykitt.people.email.find': {
    method: 'POST',
    accepts: [['fullName', 'domain']],
    optional: ['realtime', 'linkedinStandardProfileURL'],
  },
  'quickenrich.people.email.find': quickenrich,
  'tomba.people.email.find': { method: 'GET', accepts: [['domain', 'full_name']] },
  'blitzapi.people.phone.find': { method: 'POST', accepts: [['person_linkedin_url']] },
  'quickenrich.people.phone.find': quickenrich,
  'aiark.people.phone.find': { method: 'POST', accepts: [['linkedin'], ['domain', 'name']] },
  'hunter.domain-finder': { method: 'GET', accepts: [['company']], optional: ['limit'] },
  'getleadsio.companies.enrich': { method: 'GET', accepts: [['company_name'], ['domain']] },
  'crawl4ai.people.enrich': crawl4ai,
  'dropleads.people.enrich': {
    method: 'POST',
    accepts: [
      ['linkedin_url'],
      ['name', 'domain'],
      ['name', 'organization_name'],
      ['name', 'organization_name', 'domain'],
    ],
  },
  'crawl4ai.companies.enrich': { method: 'GET', accepts: [['domain']] },
  'crawl4ai.instagram.user.profile': { method: 'POST', accepts: [['username']] },
  'crawl4ai.tiktok.user.profile': { method: 'POST', accepts: [['username']] },
  'crawl4ai.google.serp.maps': { method: 'POST', accepts: [['query']], optional: ['location'] },
  [placeSearchId]: {
    method: 'POST',
    accepts: [['keyword', 'depth', 'location_code', 'language_code']],
  },
  'crawl4ai.meta-ads.library.search': { method: 'POST', accepts: [['query', 'limit']] },
  'forager.companies.tech_stack': { method: 'POST', accepts: [['domain']] },
  'jobspipe.companies.technologies': { method: 'GET', accepts: [['key', 'tier_min']] },
  'quickenrich.people.search': {
    method: 'POST',
    accepts: [['company_url', 'title', 'per_page']],
  },
  'crawl4ai.people.search': { method: 'POST', accepts: [['where', 'limit']] },
  'leadocean.people.search': { method: 'GET', accepts: [['domain', 'title', 'limit']] },
  'aviato.companies.founders': { method: 'GET', accepts: [['website', 'perPage', 'page']] },
  'forager.people.email.find.personal': {
    method: 'POST',
    accepts: [['linkedin_public_identifier']],
  },
  'millionphones.people.email.verify': { method: 'GET', accepts: [['email']] },
  'millionverifier.people.email.verify': {
    method: 'GET',
    accepts: [['email']],
    optional: ['timeout'],
  },
  'dropleads.people.search': { method: 'POST', accepts: [['filters', 'pagination']] },
  'dropleads.people.search.count': { method: 'POST', accepts: [['filters']] },
  [companySearchId]: {
    method: 'POST',
    accepts: [['search_terms', 'mode', 'filters', 'order_by', 'limit']],
    optional: ['offset_token'],
  },
  [jobSearchId]: {
    method: 'POST',
    accepts: [
      ['company_domains', 'ingested_after', 'ingested_before', 'sort_by', 'sort_order', 'limit'],
    ],
    optional: ['job_titles', 'keywords', 'cursor'],
  },
  [jobCountId]: { method: 'POST', accepts: [['company_domains', 'limit']] },
  [pageReaderId]: { method: 'POST', accepts: [['url', 'formats', 'onlyMainContent']] },
  [newsSearchId]: { method: 'POST', accepts: [['query', 'country', 'lang', 'limit']] },
  [fundingEventsId]: { method: 'GET', accepts: [['company_id_or_domain', 'limit']] },
  [toolNamesId]: { method: 'GET', accepts: [['q', 'limit', 'keyword_type']] },
  [toolCompaniesId]: {
    method: 'POST',
    accepts: [['company_technology_slug_or', 'include_total_results', 'limit', 'page']],
    optional: [
      'company_country_code_or',
      'company_domain_or',
      'min_employee_count',
      'max_employee_count',
    ],
  },
};

const otherPrices: Readonly<Partial<Record<string, number>>> = {
  'millionphones.people.email.verify': 750,
  'millionverifier.people.email.verify': 1780,
  [companySearchId]: 12_000,
  [jobSearchId]: 1750,
  [pageReaderId]: webPagePriceMicros,
  [newsSearchId]: newsPriceMicros,
  [fundingEventsId]: roundsPriceMicros,
  [toolCompaniesId]: toolCompanyCostMicros,
};

export function isSignalSourceId(value: string): value is SignalSourceId {
  return value === jobSearchId || value === jobCountId || value === pageReaderId;
}

export function isStoreSourceId(value: string): value is StoreSourceId {
  return storeSourceIds.some((id) => id === value);
}

export function isOwnerSourceId(value: string): value is OwnerSourceId {
  return ownerSourceIds.some((id) => id === value);
}

export function isFundingSourceId(value: string): value is FundingSourceId {
  return value === newsSearchId || value === fundingEventsId;
}

export function isToolSourceId(value: string): value is ToolSourceId {
  return value === toolCompaniesId || value === toolNamesId;
}

export function isSampleEndpointId(value: string): value is SampleEndpointId {
  return Object.hasOwn(endpoints, value);
}

export function readSamplePrice(endpointId: SampleEndpointId) {
  return isLookupEndpointId(endpointId)
    ? readListPriceMicros(endpointId)
    : (otherPrices[endpointId] ?? 0);
}

function isEmpty(value: unknown) {
  return value === null || (typeof value === 'string' && value.trim() === '');
}

export function acceptsRequest(
  endpointId: SampleEndpointId,
  method: string,
  parameters: Parameters,
) {
  const endpoint = endpoints[endpointId];
  const names = Object.keys(parameters).filter(
    (name) => endpoint.optional?.includes(name) !== true,
  );
  return (
    method === endpoint.method &&
    !Object.values(parameters).some(isEmpty) &&
    endpoint.accepts.some(
      (accepted) =>
        accepted.length === names.length && accepted.every((name) => names.includes(name)),
    )
  );
}
