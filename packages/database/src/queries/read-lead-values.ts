import { isBlank, leadFields, originFields } from '@swift-wing/shared';
import type { DetailOrigins, LeadField } from '@swift-wing/shared';
import type { FieldKeys } from './list-columns.ts';

export type LeadTexts = Record<LeadField, string | null>;

export function readLeadValues(
  values: Readonly<Record<string, string>>,
  fieldKeys: FieldKeys,
): LeadTexts {
  const lead: LeadTexts = {
    name: null,
    company: null,
    job_title: null,
    company_domain: null,
    country: null,
    industry: null,
    company_size: null,
    linkedin_url: null,
    work_email: null,
    phone: null,
    agreed_to_ads_on: null,
    ads_agreement: null,
  };
  for (const field of leadFields) {
    const key = fieldKeys.get(field);
    const value = key === undefined ? undefined : values[key];
    lead[field] = value === undefined || isBlank(value) ? null : value.trim();
  }
  return lead;
}

export function readLeadOrigins(
  origins: Readonly<Record<string, string>>,
  lead: LeadTexts,
  fieldKeys: FieldKeys,
): DetailOrigins {
  return Object.fromEntries(
    originFields.flatMap((field) => {
      const key = fieldKeys.get(field);
      const origin = key === undefined ? undefined : origins[key];
      return origin === undefined || lead[field] === null ? [] : [[field, origin]];
    }),
  );
}
