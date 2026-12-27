import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import type { Verification } from '../outcomes.ts';
import { judgeEmail } from './judge-email.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const dataSchema = z.object({
  email: z.string().nullish(),
  accept_all: z.boolean().nullish(),
  verification: z.object({ status: z.string().nullish() }).nullish(),
});
const answerSchema = z.object({ data: dataSchema });

function readVerification({ accept_all, verification }: z.output<typeof dataSchema>): Verification {
  if (verification === null || verification === undefined) {
    return 'no_status';
  }
  return verification.status === 'valid' && accept_all !== true ? 'verified' : 'unverified';
}

export const tombaPeopleEmailFind = {
  endpointId: 'tomba.people.email.find',
  method: 'GET',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { name, domain } = readUsableInputs(inputs);
    return name === undefined || domain === undefined ? null : { domain, full_name: name.full };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ data }) => {
      const email = data.email ?? '';
      return email === ''
        ? { kind: 'not_found' }
        : judgeEmail(email, readVerification(data), inputs);
    }),
} as const satisfies LookupAdapter;
