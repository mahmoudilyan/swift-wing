import type { LeadField } from './lead-fields.ts';

type NamedValues = Partial<
  Record<Extract<LeadField, 'name' | 'company' | 'company_domain'>, string | null | undefined>
>;

export function findLeadName({ name, company, company_domain }: NamedValues) {
  return (
    [name, company, company_domain]
      .map((value) => value?.trim() ?? '')
      .find((text) => text !== '') ?? ''
  );
}
