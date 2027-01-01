import type { EnrichmentInputs, LookupEndpointId } from '../src/index.ts';
import type { CompanyFacts } from '../src/treg/index.ts';

type Example = { body: unknown; inputs?: EnrichmentInputs };
export type Examples = {
  requests: readonly (readonly [EnrichmentInputs, unknown])[];
  found: readonly (Example & { value: string; verification: string | null })[];
  facts?: readonly (Example & { facts: CompanyFacts })[];
  missed: readonly Example[];
  refused: readonly Example[];
};
type StoreEndpointId = Extract<
  LookupEndpointId,
  | `${string}.profile`
  | `${string}maps${string}`
  | 'crawl4ai.companies.enrich'
  | 'crawl4ai.meta-ads.library.search'
>;

const store: EnrichmentInputs = {
  company: 'Golden Oud',
  domain: 'https://www.golden-oud.example/ar',
  country: 'Saudi Arabia',
  instagram: 'https://www.instagram.com/Golden.Oud/?hl=ar',
  tiktok: '@golden_oud',
};
const company = (data: Readonly<Record<string, unknown>>) => ({
  data: { domain: 'golden-oud.example', ...data },
});
const profile = (username: string, followers: number | null) => ({
  rows: [{ username, followers }],
});
const place = (website: string | null, rating: number | null, review_count: number | null) => ({
  website,
  rating,
  review_count,
});
const searchedPlace = (url: string | null, value: number | null, votes_count: number | null) => ({
  url,
  rating: value === null ? null : { value, votes_count },
});
const placeTask = (...items: readonly unknown[]) => ({ tasks: [{ result: [{ items }] }] });
const ad = (link_url: string | null, is_active = true, cards: readonly unknown[] = []) => ({
  is_active,
  link_url,
  cards,
});

export const storeExamples: Readonly<Record<StoreEndpointId, Examples>> = {
  'crawl4ai.companies.enrich': {
    requests: [[store, { domain: 'golden-oud.example' }]],
    found: [],
    facts: [
      {
        body: company({ industry: ' retail ', people_count: 12 }),
        facts: { industry: 'retail', company_size: '12' },
      },
      { body: company({ industry: null, people_count: 3 }), facts: { company_size: '3' } },
      { body: company({ industry: 'retail', people_count: 0 }), facts: { industry: 'retail' } },
      { body: company({ industry: 'x'.repeat(201) }), facts: {} },
      { body: company({ domain: 'other.example', industry: 'retail' }), facts: {} },
      { body: company({ domain: null, industry: 'retail' }), facts: {} },
    ],
    missed: [],
    refused: [],
  },
  'crawl4ai.instagram.user.profile': {
    requests: [
      [store, { username: 'golden.oud' }],
      [{ instagram: 'golden.oud' }, { username: 'golden.oud' }],
    ],
    found: [{ body: profile('Golden.Oud', 24_310), value: '24310', verification: null }],
    missed: [{ body: { rows: [] } }, { body: profile('golden.oud', null) }],
    refused: [{ body: profile('golden.oud.fans', 90) }],
  },
  'crawl4ai.tiktok.user.profile': {
    requests: [[store, { username: 'golden_oud' }]],
    found: [{ body: profile('golden_oud', 0), value: '0', verification: null }],
    missed: [{ body: { rows: [] } }],
    refused: [{ body: profile('golden', 90) }],
  },
  'crawl4ai.google.serp.maps': {
    requests: [
      [store, { query: 'Golden Oud', location: 'Saudi Arabia' }],
      [{ domain: 'golden-oud.example' }, { query: 'golden-oud.example' }],
    ],
    found: [
      {
        body: {
          rows: [
            place('https://another-shop.example/', 5, 9000),
            place('https://golden-oud.example/', 4.9, 8),
            place('https://www.golden-oud.example/ar', 4.6, 212),
          ],
        },
        value: '4.6 (212)',
        verification: null,
      },
      {
        body: { rows: [place('https://golden-oud.example/', 5, null)] },
        value: '5.0 (0)',
        verification: null,
      },
    ],
    missed: [
      { body: { rows: [] } },
      { body: { rows: [place('https://another-shop.example/', 5, 9000)] } },
      { body: { rows: [place('https://not-golden-oud.example/', 5, 9000)] } },
      { body: { rows: [place('https://golden-oud.example/', null, null)] } },
      { body: { rows: [place(null, 4.1, 12)] } },
    ],
    refused: [],
  },
  'dataforseo.serp-google-maps-live-advanced': {
    requests: [
      [store, [{ keyword: 'Golden Oud', depth: 20, location_code: 2682, language_code: 'ar' }]],
      [
        { domain: 'golden-oud.example', country: 'gb' },
        [{ keyword: 'golden-oud.example', depth: 20, location_code: 2826, language_code: 'en' }],
      ],
    ],
    found: [
      {
        body: placeTask(
          searchedPlace('https://another-shop.example/', 5, 9000),
          searchedPlace('https://golden-oud.example/', 4.6, 212),
        ),
        value: '4.6 (212)',
        verification: null,
      },
    ],
    missed: [
      { body: { tasks: [{ result: null }] } },
      { body: { tasks: [{ result: [{ items: null }] }] } },
      { body: placeTask(searchedPlace('https://golden-oud.example/', null, null)) },
    ],
    refused: [],
  },
  'crawl4ai.meta-ads.library.search': {
    requests: [[store, { query: 'golden-oud.example', limit: 30 }]],
    found: [
      {
        body: { rows: [ad(null), ad('https://shop.golden-oud.example/sale?x=1')] },
        value: 'Yes',
        verification: null,
      },
      {
        body: { rows: [ad(null, true, [{ link_url: 'https://golden-oud.example/' }])] },
        value: 'Yes',
        verification: null,
      },
    ],
    missed: [
      { body: { rows: [] } },
      { body: { rows: [ad('https://golden-oud.example/', false)] } },
      { body: { rows: [ad('https://another-shop.example/golden-oud.example')] } },
    ],
    refused: [],
  },
};

export const storeInputs = store;
