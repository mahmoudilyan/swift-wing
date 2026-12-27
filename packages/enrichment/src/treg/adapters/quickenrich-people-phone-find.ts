import { z } from 'zod';
import { judgePhone } from './judge-phone.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';
import { toQuickenrichRequest } from './quickenrich-request.ts';

const answerSchema = z.object({
  data: z
    .object({
      employee_phone: z.string().nullish(),
      employee_phone_type: z.string().nullish(),
    })
    .nullable(),
});

export const quickenrichPeoplePhoneFind = {
  endpointId: 'quickenrich.people.phone.find',
  method: 'GET',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: toQuickenrichRequest,
  readAnswer: (body) =>
    readWith(answerSchema, body, ({ data }) => {
      const phone = data?.employee_phone ?? '';
      if (phone === '') {
        return { kind: 'not_found' };
      }
      return data?.employee_phone_type?.toLowerCase() === 'landline'
        ? { kind: 'rejected' }
        : judgePhone(phone);
    }),
} as const satisfies LookupAdapter;
