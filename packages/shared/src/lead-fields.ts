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

export function readLeadField(value: string | null): LeadField | null {
  return leadFields.find((field) => field === value) ?? null;
}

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

export const storeFields = [
  'whatsapp',
  'instagram',
  'tiktok',
  'snapchat',
  'commercial_registration',
  'tools',
] as const;
export type StoreField = (typeof storeFields)[number];

export const columnFields = [...leadFields, ...storeFields] as const;
export const columnFieldSchema = z.enum(columnFields);
export type ColumnField = z.output<typeof columnFieldSchema>;

export const columnFieldLabels: Record<ColumnField, string> = {
  ...leadFieldLabels,
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  snapchat: 'Snapchat',
  commercial_registration: 'Commercial registration',
  tools: 'Tools it uses',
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

export const columnOutputs = [...lookupOutputs, ...storeFields] as const;
export const columnOutputSchema = z.enum(columnOutputs);
export type ColumnOutput = z.output<typeof columnOutputSchema>;

export function isStoreField(value: string | null): value is StoreField {
  return storeFields.some((field) => field === value);
}

export function readLookupOutput(value: string | null): LookupOutput | null {
  return lookupOutputs.find((output) => output === value) ?? null;
}

export function findOutputField(output: ColumnOutput): ColumnField {
  return isStoreField(output) ? output : lookupOutputFields[output];
}

const earlierNames: Partial<Record<StoreField, string>> = { tools: 'Uses' };

export function findColumnOfOutput<Column extends { field: ColumnField | null; name: string }>(
  columns: readonly Column[],
  output: ColumnOutput,
): Column | undefined {
  const field = findOutputField(output);
  const known = columns.find((column) => column.field === field);
  if (known !== undefined || !isStoreField(field)) {
    return known;
  }
  const names = [columnFieldLabels[field], earlierNames[field]].map((name) => name?.toLowerCase());
  return columns.find(
    ({ field: other, name }) => other === null && names.includes(name.trim().toLowerCase()),
  );
}
