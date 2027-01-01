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
  'agreed_to_ads_on',
  'ads_agreement',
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
  agreed_to_ads_on: 'Agreed to ads on',
  ads_agreement: 'How they agreed to ads',
};

export const storeFields = [
  'whatsapp',
  'instagram',
  'tiktok',
  'snapchat',
  'commercial_registration',
  'tools',
  'product_count',
] as const;
export type StoreField = (typeof storeFields)[number];

export const measureFields = [
  'instagram_followers',
  'tiktok_followers',
  'google_rating',
  'meta_ads',
  'monthly_visits',
  'team_tools',
] as const;
export type MeasureField = (typeof measureFields)[number];

export const founderFields = ['founder_name', 'founder_linkedin'] as const;
export type FounderField = (typeof founderFields)[number];

const ownFields = [...storeFields, ...measureFields, ...founderFields, 'personal_email'] as const;
export type OwnField = (typeof ownFields)[number];

export const columnFields = [...leadFields, ...ownFields] as const;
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
  product_count: 'Products for sale',
  instagram_followers: 'Instagram followers',
  tiktok_followers: 'TikTok followers',
  google_rating: 'Google rating',
  meta_ads: 'Runs Meta ads',
  monthly_visits: 'Monthly visits',
  team_tools: 'Tools in job posts',
  founder_name: 'Founder name',
  founder_linkedin: 'Founder LinkedIn',
  personal_email: 'Personal email',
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

export const companyFacts = ['industry', 'company_size', ...founderFields] as const;
export type CompanyFact = (typeof companyFacts)[number];
export type CompanyFacts = Partial<Record<CompanyFact, string>>;

export const companyOutputs = [...companyFacts, ...measureFields] as const;
export type CompanyOutput = (typeof companyOutputs)[number];

export const columnOutputs = [
  ...lookupOutputs,
  'personal_email',
  ...storeFields,
  ...companyOutputs,
] as const;
export const columnOutputSchema = z.enum(columnOutputs);
export type ColumnOutput = z.output<typeof columnOutputSchema>;

export function isStoreField(value: string | null): value is StoreField {
  return storeFields.some((field) => field === value);
}

export function isCompanyOutput(value: string | null): value is CompanyOutput {
  return companyOutputs.some((output) => output === value);
}

export function isCompanyFact(value: string | null): value is CompanyFact {
  return companyFacts.some((fact) => fact === value);
}

export function isAboutWebsite(output: ColumnOutput): output is CompanyOutput | StoreField {
  return isStoreField(output) || isCompanyOutput(output);
}

export function isOwnField(field: ColumnField | null): field is OwnField {
  return ownFields.some((own) => own === field);
}

const numberFields: ReadonlySet<ColumnField | null> = new Set([
  'company_size',
  'product_count',
  'instagram_followers',
  'tiktok_followers',
  'google_rating',
  'monthly_visits',
]);

export function holdsNumbers(field: ColumnField | null) {
  return numberFields.has(field);
}

export function readLookupOutput(value: string | null): LookupOutput | null {
  return lookupOutputs.find((output) => output === value) ?? null;
}

export function findOutputField(output: ColumnOutput): ColumnField {
  return isAboutWebsite(output) || output === 'personal_email'
    ? output
    : lookupOutputFields[output];
}

const earlierNames: Partial<Record<ColumnField, string>> = { tools: 'Uses' };

export function findColumnOfOutput<Column extends { field: ColumnField | null; name: string }>(
  columns: readonly Column[],
  output: ColumnOutput,
): Column | undefined {
  const field = findOutputField(output);
  const known = columns.find((column) => column.field === field);
  if (known !== undefined || !isOwnField(field)) {
    return known;
  }
  const names = [columnFieldLabels[field], earlierNames[field]].map((name) => name?.toLowerCase());
  return columns.find(
    ({ field: other, name }) => other === null && names.includes(name.trim().toLowerCase()),
  );
}
