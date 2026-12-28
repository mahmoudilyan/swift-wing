import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { judgeTitle } from './judge-title.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  person: z.object({ name: z.string().nullish(), title: z.string().nullish() }).nullable(),
});

export const dropleadsPeopleEnrich = {
  endpointId: 'dropleads.people.enrich',
  method: 'POST',
  missStatuses: [400],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { company, domain, linkedin_url, name } = readUsableInputs(inputs);
    if (linkedin_url !== undefined) {
      return { linkedin_url };
    }
    if (name === undefined || (domain === undefined && company === undefined)) {
      return null;
    }
    return {
      name: name.full,
      ...(company === undefined ? {} : { organization_name: company }),
      ...(domain === undefined ? {} : { domain }),
    };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ person }) =>
      person === null ? { kind: 'not_found' } : judgeTitle(person, inputs),
    ),
} as const satisfies LookupAdapter;
