import type { AudienceLead } from '@swift-wing/database';
import { findCountryCode, leadKeys, readDomain } from '@swift-wing/shared';
import type { LeadCountries } from '@swift-wing/shared';
import { readPlainTexts } from './match-keys.ts';
import type { PlainDetails } from './match-keys.ts';
import { readDomainCountry } from './website/read-domain-country.ts';

export type KnownLead = { source: AudienceLead; plain: PlainDetails; countries: LeadCountries };

function findWebsiteCountry(website: string | null) {
  const domain = readDomain(website ?? '');
  if (domain === undefined) {
    return null;
  }
  return domain.endsWith('.eu') ? 'EU' : readDomainCountry(domain);
}

function readCountries(source: AudienceLead, country: string | undefined): LeadCountries {
  const { lead, origins, other, phone } = source;
  const websites = [lead.company_domain, ...other.websites];
  return {
    lead: country ?? null,
    isLeadFound: origins.country !== undefined,
    hints: [
      ...(phone?.countries ?? []),
      ...other.countries,
      ...websites.flatMap((website) => findWebsiteCountry(website) ?? []),
    ],
  };
}

export function readKnownLead(source: AudienceLead): KnownLead {
  const { lead, phone } = source;
  const countryCode = lead.country === null ? undefined : findCountryCode(lead.country);
  const texts = readPlainTexts({
    name: lead.name ?? undefined,
    company: lead.company ?? undefined,
    jobTitle: lead.job_title ?? undefined,
    email: lead.work_email ?? undefined,
    countryCode,
  });
  return {
    source,
    plain: { ...texts, phone: phone?.e164 ?? undefined },
    countries: readCountries(source, countryCode),
  };
}

function listPersonKeys({ source, plain }: KnownLead) {
  const mailbox = plain.googleEmail ?? plain.email;
  const names = mailbox === undefined ? leadKeys(source.lead) : [];
  return [
    ...(mailbox === undefined ? [] : [`email ${mailbox}`]),
    ...(plain.phone === undefined ? [] : [`phone ${plain.phone}`]),
    ...names.filter(({ kind }) => kind === 'name_company').map(({ key }) => `name ${key}`),
  ];
}

export function groupPeople(leads: readonly KnownLead[]): KnownLead[][] {
  const parents = leads.map((_, index) => index);
  const firstByKey = new Map<string, number>();

  function findFirst(index: number) {
    let first = index;
    for (let parent = parents[first] ?? first; parent !== first; parent = parents[first] ?? first) {
      parents[first] = parents[parent] ?? parent;
      first = parent;
    }
    return first;
  }

  for (const [index, lead] of leads.entries()) {
    for (const key of listPersonKeys(lead)) {
      const known = findFirst(firstByKey.get(key) ?? index);
      const own = findFirst(index);
      parents[Math.max(known, own)] = Math.min(known, own);
      firstByKey.set(key, Math.min(known, own));
    }
  }
  const people = Map.groupBy(leads.entries(), ([index]) => findFirst(index));
  return [...people.values()].map((entries) => entries.map(([, lead]) => lead));
}
