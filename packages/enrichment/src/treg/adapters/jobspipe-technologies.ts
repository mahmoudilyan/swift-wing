import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { cleanText } from '../clean-text.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';
import { leadsToWebsite } from './read-own-website.ts';

const mostTools = 40;
const longestName = 60;
const answerSchema = z.object({
  company: z.object({ domain: z.string().nullish() }).nullish(),
  data: z.array(
    z.object({
      technology: z.object({ name: z.string(), parent_category: z.string().nullish() }),
      jobs: z.number().nullish(),
    }),
  ),
});

export const jobspipeTechnologies = {
  endpointId: 'jobspipe.companies.technologies',
  method: 'GET',
  missStatuses: [404],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { domain } = readUsableInputs(inputs);
    return domain === undefined ? null : { key: domain, tier_min: 'likely' };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ company, data }) => {
      if (!leadsToWebsite(company?.domain, readUsableInputs(inputs).domain)) {
        return { kind: 'rejected' };
      }
      const names = data
        .filter(({ technology }) => technology.parent_category === 'Software and tools')
        .sort((left, right) => (right.jobs ?? 0) - (left.jobs ?? 0))
        .map(({ technology }) => cleanText(technology.name))
        .filter((name) => name !== '' && name.length <= longestName);
      const value = [...new Set(names)].slice(0, mostTools).join(', ');
      return value === '' ? { kind: 'not_found' } : { kind: 'found', value, verification: null };
    }),
} as const satisfies LookupAdapter;
