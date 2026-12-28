import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { judgePhone } from './judge-phone.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  data: z.object({ data: z.array(z.array(z.string())).nullish() }).nullable(),
});

export const aiarkPeoplePhoneFind = {
  endpointId: 'aiark.people.phone.find',
  method: 'POST',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { linkedin_url: linkedin, name, domain } = readUsableInputs(inputs);
    if (linkedin !== undefined) {
      return { linkedin };
    }
    return name === undefined || domain === undefined ? null : { domain, name: name.full };
  },
  readAnswer: (body) =>
    readWith(answerSchema, body, ({ data }) => {
      const phone = data?.data?.flat()[0] ?? '';
      return phone === '' ? { kind: 'not_found' } : judgePhone(phone);
    }),
} as const satisfies LookupAdapter;
