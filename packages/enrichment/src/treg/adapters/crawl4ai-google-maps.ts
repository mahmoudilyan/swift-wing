import { readCountry } from '@swift-wing/shared';
import { z } from 'zod';
import { describePlaceSearch, judgePlaces } from './judge-place.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  rows: z.array(
    z.object({
      website: z.string().nullish(),
      rating: z.number().nullish(),
      review_count: z.number().int().nullish(),
    }),
  ),
});

export const crawl4aiGoogleMaps = {
  endpointId: 'crawl4ai.google.serp.maps',
  method: 'POST',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const search = describePlaceSearch(inputs);
    if (search === undefined) {
      return null;
    }
    const { country, name } = search;
    return { query: name, ...(country === undefined ? {} : { location: readCountry(country) }) };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ rows }) =>
      judgePlaces(
        rows.map(({ rating, review_count: reviews, website }) => ({ rating, reviews, website })),
        inputs,
      ),
    ),
} as const satisfies LookupAdapter;
