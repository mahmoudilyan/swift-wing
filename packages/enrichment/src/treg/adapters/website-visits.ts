import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { readWith } from './lookup-adapter.ts';
import type { AdapterAnswer, LookupAdapter } from './lookup-adapter.ts';
import { leadsToWebsite } from './read-own-website.ts';

const foragerSchema = z.object({
  domain: z.string().nullable(),
  similarweb_traffic: z.number().nonnegative().nullish(),
});

function describeVisits(count: number | null | undefined): AdapterAnswer {
  const whole = Math.round(count ?? 0);
  return whole > 0
    ? { kind: 'found', value: String(whole), verification: null }
    : { kind: 'not_found' };
}

export const foragerVisits = {
  endpointId: 'forager.companies.tech_stack',
  method: 'POST',
  missStatuses: [404],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { domain } = readUsableInputs(inputs);
    return domain === undefined ? null : { domain };
  },
  readAnswer: (body, inputs) =>
    readWith(foragerSchema, body, ({ domain, similarweb_traffic }) =>
      leadsToWebsite(domain, readUsableInputs(inputs).domain)
        ? describeVisits(similarweb_traffic)
        : { kind: 'rejected' },
    ),
} as const satisfies LookupAdapter;
