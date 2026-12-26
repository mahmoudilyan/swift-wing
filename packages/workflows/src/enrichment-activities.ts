import { ApplicationFailure } from '@temporalio/activity';

export type LookupRequest = {
  providerId: string;
  domain: string;
};

export type EnrichmentProvider = (domain: string) => Promise<string | null>;

export type EnrichmentActivities = {
  lookupProvider: (request: LookupRequest) => Promise<string | null>;
};

export function createEnrichmentActivities(
  providers: ReadonlyMap<string, EnrichmentProvider>,
): EnrichmentActivities {
  return {
    async lookupProvider({ providerId, domain }) {
      const provider = providers.get(providerId);
      if (provider === undefined) {
        throw ApplicationFailure.nonRetryable(
          `Unknown enrichment provider: ${providerId}`,
          'UnknownProvider',
        );
      }
      return provider(domain);
    },
  };
}
