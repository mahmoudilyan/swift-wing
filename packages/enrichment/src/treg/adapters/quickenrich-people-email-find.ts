import { z } from 'zod';
import { judgeEmail } from './judge-email.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';
import { toQuickenrichRequest } from './quickenrich-request.ts';

const answerSchema = z.object({ data: z.object({ email: z.string().nullish() }).nullable() });

export const quickenrichPeopleEmailFind = {
  endpointId: 'quickenrich.people.email.find',
  method: 'GET',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: toQuickenrichRequest,
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ data }) => {
      const email = data?.email ?? '';
      return email === '' ? { kind: 'not_found' } : judgeEmail(email, 'no_status', inputs);
    }),
} as const satisfies LookupAdapter;
