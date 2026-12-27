import { foldCompany, readDomain } from '@swift-wing/shared';
import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  found: z.boolean(),
  company: z.object({ org_domain: z.string().nullish(), co_name: z.string().nullish() }).nullish(),
});

export const getleadsioCompaniesEnrich = {
  endpointId: 'getleadsio.companies.enrich',
  method: 'GET',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { company } = readUsableInputs(inputs);
    return company === undefined ? null : { company_name: company };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ found, company }) => {
      if (!found) {
        return { kind: 'not_found' };
      }
      const domain = readDomain(company?.org_domain ?? '');
      const asked = foldCompany(inputs.company ?? '');
      const isAsked = asked !== '' && foldCompany(company?.co_name ?? '') === asked;
      return domain === undefined || !isAsked
        ? { kind: 'rejected' }
        : { kind: 'found', value: domain, verification: null };
    }),
} as const satisfies LookupAdapter;
