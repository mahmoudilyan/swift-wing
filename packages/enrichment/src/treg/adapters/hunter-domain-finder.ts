import { foldCompany, readDomain } from '@swift-wing/shared';
import { z } from 'zod';
import { minimumCompanyLength } from '../../provider-catalog.ts';
import { readUsableInputs } from '../../usable-inputs.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';

const answerSchema = z.object({
  data: z.array(
    z.object({
      domain: z.string().nullish(),
      company_name: z.string().nullish(),
      email_count: z.number().nullish(),
    }),
  ),
});

export const hunterDomainFinder = {
  endpointId: 'hunter.domain-finder',
  method: 'GET',
  missStatuses: [],
  throttleStatuses: [],
  toRequest: (inputs) => {
    const { company } = readUsableInputs(inputs);
    return company === undefined || company.length < minimumCompanyLength
      ? null
      : { company, limit: '10' };
  },
  readAnswer: (body, inputs) =>
    readWith(answerSchema, body, ({ data }) => {
      const asked = foldCompany(inputs.company ?? '');
      const [best] = data
        .filter(({ company_name }) => asked !== '' && foldCompany(company_name ?? '') === asked)
        .flatMap(({ domain, email_count }) => {
          const value = readDomain(domain ?? '');
          return value === undefined ? [] : [{ value, emailCount: email_count ?? 0 }];
        })
        .sort(
          (left, right) =>
            right.emailCount - left.emailCount ||
            left.value.length - right.value.length ||
            (left.value < right.value ? -1 : 1),
        );
      return best === undefined
        ? { kind: 'not_found' }
        : { kind: 'found', value: best.value, verification: null };
    }),
} as const satisfies LookupAdapter;
