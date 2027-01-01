import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';
import { leadsToWebsite } from './read-own-website.ts';

const adCount = 30;
const linkSchema = z.object({ link_url: z.string().nullish() });
const answerSchema = z.object({
  rows: z.array(
    linkSchema.extend({
      is_active: z.boolean().nullish(),
      cards: z.array(linkSchema).nullish(),
    }),
  ),
});

export const crawl4aiMetaAds = {
  endpointId: 'crawl4ai.meta-ads.library.search',
  method: 'POST',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { domain } = readUsableInputs(inputs);
    return domain === undefined ? null : { query: domain, limit: adCount };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ rows }) => {
      const { domain } = readUsableInputs(inputs);
      const isRunning = rows.some(
        ({ cards, is_active, link_url }) =>
          is_active === true &&
          [link_url, ...(cards ?? []).map((card) => card.link_url)].some((link) =>
            leadsToWebsite(link, domain),
          ),
      );
      return isRunning
        ? { kind: 'found', value: 'Yes', verification: null }
        : { kind: 'not_found' };
    }),
} as const satisfies LookupAdapter;
