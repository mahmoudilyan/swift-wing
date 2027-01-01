import { readUsableInputs } from '../../usable-inputs.ts';
import type { EnrichmentInputs } from '../../usable-inputs.ts';
import type { AdapterAnswer } from './lookup-adapter.ts';
import { leadsToWebsite } from './read-own-website.ts';

export type Place = {
  website: string | null | undefined;
  rating: number | null | undefined;
  reviews: number | null | undefined;
};

export function describePlaceSearch(inputs: EnrichmentInputs) {
  const { company, country, domain } = readUsableInputs(inputs);
  return domain === undefined ? undefined : { country, name: company ?? domain };
}

export function judgePlaces(places: readonly Place[], inputs: EnrichmentInputs): AdapterAnswer {
  const { domain } = readUsableInputs(inputs);
  const [best] = places
    .flatMap(({ rating, reviews, website }) =>
      typeof rating === 'number' && rating > 0 && leadsToWebsite(website, domain)
        ? [{ rating, reviews: reviews ?? 0 }]
        : [],
    )
    .toSorted((left, right) => right.reviews - left.reviews);
  return best === undefined
    ? { kind: 'not_found' }
    : {
        kind: 'found',
        value: `${best.rating.toFixed(1)} (${best.reviews})`,
        verification: null,
      };
}
