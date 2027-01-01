import { isBlank } from '@swift-wing/shared';
import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { cleanText } from '../clean-text.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';
import { leadsToWebsite } from './read-own-website.ts';

const longestIndustry = 200;
const answerSchema = z.object({
  data: z.object({
    domain: z.string().nullish(),
    industry: z.string().nullish(),
    people_count: z.number().int().nullish(),
  }),
});

function readIndustry(value: string) {
  const industry = cleanText(value);
  return isBlank(industry) || industry.length > longestIndustry ? {} : { industry };
}

export const crawl4aiCompaniesEnrich = {
  endpointId: 'crawl4ai.companies.enrich',
  method: 'GET',
  missStatuses: [404],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { domain } = readUsableInputs(inputs);
    return domain === undefined ? null : { domain };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ data }) => {
      if (!leadsToWebsite(data.domain, readUsableInputs(inputs).domain)) {
        return { kind: 'facts', facts: {} };
      }
      const size = data.people_count ?? 0;
      return {
        kind: 'facts',
        facts: {
          ...readIndustry(data.industry ?? ''),
          ...(size > 0 ? { company_size: String(size) } : {}),
        },
      };
    }),
} as const satisfies LookupAdapter;
