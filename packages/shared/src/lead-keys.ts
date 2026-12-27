import type { LeadField } from './lead-fields.ts';
import {
  foldCompany,
  foldText,
  isBlank,
  readDomain,
  readEmail,
  readLinkedinSlug,
} from './lead-values.ts';

export const leadKeyKinds = ['linkedin', 'email', 'name_domain', 'name_company'] as const;
export type LeadKeyKind = (typeof leadKeyKinds)[number];
export type LeadKey = { kind: LeadKeyKind; key: string };
export type LeadValues = Partial<Record<LeadField, string | null>>;

const longestKey = 500;
export const strongKeyKinds: readonly LeadKeyKind[] = ['linkedin', 'email'];

function readFilled(value: string | null | undefined) {
  return value === null || value === undefined || isBlank(value) ? '' : value;
}

export function leadKeys(lead: LeadValues): LeadKey[] {
  const name = foldText(readFilled(lead.name));
  const company = foldCompany(readFilled(lead.company));
  const domain = readDomain(readFilled(lead.company_domain));
  const keys: { kind: LeadKeyKind; key: string | undefined }[] = [
    { kind: 'linkedin', key: readLinkedinSlug(readFilled(lead.linkedin_url)) },
    { kind: 'email', key: readEmail(readFilled(lead.work_email)) },
    { kind: 'name_domain', key: name && domain ? `${name}|${domain}` : undefined },
    { kind: 'name_company', key: name && company ? `${name}|${company}` : undefined },
  ];
  return keys.flatMap(({ kind, key }) =>
    key === undefined || key.length > longestKey ? [] : [{ kind, key }],
  );
}

export function areSamePerson(left: readonly LeadKey[], right: readonly LeadKey[]) {
  const shared = left.filter(({ kind, key }) =>
    right.some((other) => other.kind === kind && other.key === key),
  );
  if (shared.some(({ kind }) => strongKeyKinds.includes(kind))) {
    return true;
  }
  const disagrees = strongKeyKinds.some((strong) =>
    [left, right].every((keys) => keys.some(({ kind }) => kind === strong)),
  );
  return shared.length > 0 && !disagrees;
}
