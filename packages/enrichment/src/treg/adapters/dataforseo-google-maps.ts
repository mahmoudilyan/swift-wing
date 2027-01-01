import { z } from 'zod';
import { findSearchPlace } from './find-search-place.ts';
import { describePlaceSearch, judgePlaces } from './judge-place.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const placeCount = 20;
const placeSchema = z.object({
  url: z.string().nullish(),
  rating: z.object({ value: z.number().nullish(), votes_count: z.number().nullish() }).nullish(),
});
const answerSchema = z.object({
  tasks: z
    .array(
      z.object({
        result: z.array(z.object({ items: z.array(placeSchema).nullish() })).nullish(),
      }),
    )
    .min(1),
});

export const dataforseoGoogleMaps = {
  endpointId: 'dataforseo.serp-google-maps-live-advanced',
  method: 'POST',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const search = describePlaceSearch(inputs);
    const place = findSearchPlace(search?.country);
    return search === undefined || place === undefined
      ? null
      : [{ keyword: search.name, depth: placeCount, ...place }];
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ tasks }) =>
      judgePlaces(
        tasks
          .flatMap(({ result }) => result ?? [])
          .flatMap(({ items }) => items ?? [])
          .map(({ rating, url }) => ({
            website: url,
            rating: rating?.value,
            reviews: rating?.votes_count,
          })),
        inputs,
      ),
    ),
} as const satisfies LookupAdapter;
