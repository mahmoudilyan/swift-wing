import { websiteEndpointId } from './provider-catalog.ts';
import type { LookupEndpointId } from './provider-catalog.ts';

type SourceKey<Id extends string> = Id extends `${infer Key}.${string}` ? Key : Id;
type KnownSource = SourceKey<LookupEndpointId | typeof websiteEndpointId>;

const sourceNames: Readonly<Record<KnownSource, string>> = {
  website: 'Website',
  crawl4ai: 'Crawl4AI',
  trykitt: 'TryKitt',
  quickenrich: 'QuickEnrich',
  tomba: 'Tomba',
  blitzapi: 'BlitzAPI',
  aiark: 'AI Ark',
  hunter: 'Hunter',
  getleadsio: 'GetLeads.io',
  dropleads: 'DropLeads',
  dataforseo: 'DataForSEO',
  leadocean: 'LeadOcean',
  aviato: 'Aviato',
  forager: 'Forager',
  jobspipe: 'JobsPipe',
};
const namesByKey: ReadonlyMap<string, string> = new Map(Object.entries(sourceNames));

export function nameSource(endpointId: string | null): string | null {
  return namesByKey.get(endpointId?.split('.')[0] ?? '') ?? null;
}
