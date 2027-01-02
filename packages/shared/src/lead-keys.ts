import type { LeadField } from './lead-fields.ts';
import {
  foldCompany,
  foldText,
  isBlank,
  readCompanyAddress,
  readDomain,
  readLinkedinSlug,
  readSpacedEmail,
} from './lead-values.ts';

export const leadKeyKinds = [
  'linkedin',
  'email',
  'name_domain',
  'name_company',
  'company_domain',
] as const;
export type LeadKeyKind = (typeof leadKeyKinds)[number];
export type LeadKey = { kind: LeadKeyKind; key: string };
export type LeadValues = Partial<Record<LeadField, string | null>>;

const longestKey = 500;
export const strongKeyKinds: readonly LeadKeyKind[] = ['linkedin', 'email', 'company_domain'];

function readFilled(value: string | null | undefined) {
  return value === null || value === undefined || isBlank(value) ? '' : value;
}

export function companyKeys({ company_domain: domain }: Pick<LeadValues, 'company_domain'>) {
  const key = readCompanyAddress(readFilled(domain));
  return key === undefined ? [] : [{ kind: 'company_domain' as const, key }];
}

export function leadKeys(lead: LeadValues): LeadKey[] {
  const name = foldText(readFilled(lead.name));
  const company = foldCompany(readFilled(lead.company));
  const domain = readDomain(readFilled(lead.company_domain));
  const isPerson = [lead.name, lead.work_email, lead.linkedin_url].some(
    (value) => readFilled(value) !== '',
  );
  const companies = isPerson ? [] : companyKeys(lead);
  const keys: { kind: LeadKeyKind; key: string | undefined }[] = [
    { kind: 'linkedin', key: readLinkedinSlug(readFilled(lead.linkedin_url)) },
    { kind: 'email', key: readSpacedEmail(readFilled(lead.work_email)) },
    { kind: 'name_domain', key: name && domain ? `${name}|${domain}` : undefined },
    { kind: 'name_company', key: name && company ? `${name}|${company}` : undefined },
    ...companies,
  ];
  return keys.flatMap(({ kind, key }) =>
    key === undefined || key.length > longestKey ? [] : [{ kind, key }],
  );
}
