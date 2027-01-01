import { readEmail, readLinkedinSlug } from '@swift-wing/shared';
import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { isPrivateMailbox } from './judge-email.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const foragerSchema = z.array(
  z.object({ email: z.string().nullable(), validation_status: z.string().nullish() }),
);

export const foragerPersonalEmail = {
  endpointId: 'forager.people.email.find.personal',
  method: 'POST',
  missStatuses: [404],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const slug = readLinkedinSlug(readUsableInputs(inputs).linkedin_url ?? '');
    return slug === undefined ? null : { linkedin_public_identifier: slug };
  },
  readAnswer: (body) =>
    readWith(foragerSchema, body, (emails) => {
      const email = emails
        .filter(({ validation_status }) => validation_status === 'valid')
        .map((found) => readEmail(found.email ?? ''))
        .find((value) => value !== undefined && isPrivateMailbox(value));
      if (email !== undefined) {
        return { kind: 'found', value: email, verification: 'verified' };
      }
      return { kind: emails.length === 0 ? 'not_found' : 'rejected' };
    }),
} as const satisfies LookupAdapter;
