import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { judgeEmail } from './judge-email.ts';
import { isSomebodyElse } from './judge-title.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  data: z.object({
    name: z.string().nullish(),
    email: z
      .object({
        value: z.string().nullish(),
        status: z.string().nullish(),
        verified: z.boolean().nullish(),
      })
      .nullish(),
  }),
});

export const crawl4aiPeopleEmailFind = {
  endpointId: 'crawl4ai.people.email.find',
  method: 'GET',
  missStatuses: [404],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { linkedin_url: linkedin, name, domain } = readUsableInputs(inputs);
    if (linkedin !== undefined) {
      return { linkedin };
    }
    return name === undefined || domain === undefined ? null : { name: name.full, domain };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ data: { name, email } }) => {
      const value = email?.value ?? '';
      if (value === '') {
        return { kind: 'not_found' };
      }
      if (isSomebodyElse(name, inputs)) {
        return { kind: 'rejected' };
      }
      const isVerified = email?.verified === true && email.status === 'valid';
      return judgeEmail(value, isVerified ? 'verified' : 'unverified', inputs);
    }),
} as const satisfies LookupAdapter;
