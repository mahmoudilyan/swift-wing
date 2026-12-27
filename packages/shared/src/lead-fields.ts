import { z } from 'zod';

export const leadFields = [
  'name',
  'company',
  'job_title',
  'company_domain',
  'country',
  'industry',
  'company_size',
  'linkedin_url',
  'work_email',
  'phone',
] as const;

export const leadFieldSchema = z.enum(leadFields);
export type LeadField = z.output<typeof leadFieldSchema>;

export const leadFieldLabels: Record<LeadField, string> = {
  name: 'Name',
  company: 'Company',
  job_title: 'Job title',
  company_domain: 'Company domain',
  country: 'Country',
  industry: 'Industry',
  company_size: 'Company size',
  linkedin_url: 'LinkedIn URL',
  work_email: 'Work email',
  phone: 'Phone',
};

export const lookupOutputs = ['work_email', 'phone_number', 'company_domain', 'job_title'] as const;

export const lookupOutputSchema = z.enum(lookupOutputs);
export type LookupOutput = z.output<typeof lookupOutputSchema>;

export const lookupOutputFields = {
  work_email: 'work_email',
  phone_number: 'phone',
  company_domain: 'company_domain',
  job_title: 'job_title',
} as const satisfies Record<LookupOutput, LeadField>;
