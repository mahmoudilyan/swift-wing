import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { judgePhone } from './judge-phone.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({ found: z.boolean(), phone: z.string().nullish() });

export const blitzapiPeoplePhoneFind = {
  endpointId: 'blitzapi.people.phone.find',
  method: 'POST',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { linkedin_url } = readUsableInputs(inputs);
    return linkedin_url === undefined ? null : { person_linkedin_url: linkedin_url };
  },
  readAnswer: (body) =>
    readWith(answerSchema, body, ({ found, phone }) =>
      found ? judgePhone(phone ?? '') : { kind: 'not_found' },
    ),
} as const satisfies LookupAdapter;
