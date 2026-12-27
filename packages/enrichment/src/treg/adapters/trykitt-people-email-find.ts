import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { judgeEmail } from './judge-email.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  email: z.string().nullable(),
  validity: z.string().nullish(),
  validSMTP: z.boolean().nullish(),
});

export const trykittPeopleEmailFind = {
  endpointId: 'trykitt.people.email.find',
  method: 'POST',
  missStatuses: [],
  throttleStatuses: [402, 418, 429],
  toRequest: (inputs) => {
    const { linkedin_url: linkedin, name, domain } = readUsableInputs(inputs);
    if (name === undefined || domain === undefined) {
      return null;
    }
    return {
      fullName: name.full,
      domain,
      realtime: true,
      ...(linkedin === undefined ? {} : { linkedinStandardProfileURL: linkedin }),
    };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ email, validity, validSMTP }) => {
      if (email === null || email === '' || email === 'no-results-found') {
        return { kind: 'not_found' };
      }
      const isVerified = validity === 'valid' && validSMTP !== false;
      return judgeEmail(email, isVerified ? 'verified' : 'unverified', inputs);
    }),
} as const satisfies LookupAdapter;
