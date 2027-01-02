import type { AudienceLead } from '@swift-wing/database';
import {
  findCountryCode,
  leadKeys,
  readDomain,
  readLinkedinSlug,
  readMailbox,
  strongKeyKinds,
} from '@swift-wing/shared';
import type { LeadCountries } from '@swift-wing/shared';
import { isPlaceholderPhone } from '@swift-wing/shared/phone';
import { readPlainTexts } from './match-keys.ts';
import type { PlainDetails } from './match-keys.ts';
import { readDomainCountry } from './website/read-domain-country.ts';

export type KnownLead = {
  source: AudienceLead;
  plain: PlainDetails;
  countries: readonly LeadCountries[];
};

type Place = AudienceLead['other'][number];

const europeanEndings = new Set(['eu', 'xn--qxa6a', 'xn--e1a4c']);
const unknownPlace: LeadCountries = { lead: null, isLeadFound: false, hints: [] };

function readEnding(address: string) {
  const domain = readDomain(address);
  const ending = domain?.split('.').at(-1) ?? '';
  const country = domain === undefined ? null : readDomainCountry(domain);
  return {
    country: europeanEndings.has(ending) ? 'EU' : country,
    isForeign: ending.startsWith('xn--'),
  };
}

function readPlace({ country, isCountryFound, phoneCountries, website }: Place): LeadCountries[] {
  const endings = (website?.split(/[\s,;،؛|]+/) ?? []).map(readEnding);
  const place = {
    lead: country,
    isLeadFound: isCountryFound,
    hints: [...phoneCountries, ...endings.flatMap((ending) => ending.country ?? [])],
  };
  const isUnknown = endings.some((ending) => ending.country === null && ending.isForeign);
  return isUnknown ? [place, unknownPlace] : [place];
}

function readCountries({ lead, origins, other, phone }: AudienceLead, country: string | undefined) {
  const own = {
    country: country ?? null,
    isCountryFound: origins.country !== undefined,
    phoneCountries: phone?.countries ?? [],
    website: lead.company_domain,
  };
  return [own, ...other].flatMap(readPlace);
}

function readSendablePhone({ phone }: AudienceLead) {
  const number = phone?.e164 ?? undefined;
  return number === undefined || isPlaceholderPhone(number) ? undefined : number;
}

export function readKnownLead(source: AudienceLead): KnownLead {
  const { lead } = source;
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
    plain: { ...texts, phone: readSendablePhone(source) },
    countries: readCountries(source, countryCode),
  };
}

export function listNames({ source }: KnownLead) {
  return leadKeys(source.lead).filter(({ kind }) => !strongKeyKinds.includes(kind));
}

export function findMailbox({ plain: { email } }: KnownLead) {
  return email === undefined ? undefined : readMailbox(email);
}

export function findLinkedin({ source: { lead } }: KnownLead) {
  return lead.linkedin_url === null ? undefined : readLinkedinSlug(lead.linkedin_url);
}

function listPersonKeys(lead: KnownLead) {
  const { phone } = lead.plain;
  const mailbox = findMailbox(lead);
  const names = mailbox === undefined ? listNames(lead) : [];
  return [
    ...(mailbox === undefined ? [] : [`email ${mailbox}`]),
    ...(phone === undefined ? [] : [`phone ${phone}`]),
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
