import { z } from 'zod';
import { readUsableInputs } from '../../usable-inputs.ts';
import type { EnrichmentInputs } from '../../usable-inputs.ts';
import { pickFounder } from './judge-founder.ts';
import { readWith } from './lookup-adapter.ts';
import type { LookupAdapter } from './lookup-adapter.ts';
import { leadsToWebsite } from './read-own-website.ts';

const text = z.string().nullish();
const askedTitles = [
  'founder',
  'co-founder',
  'cofounder',
  'founding',
  'owner',
  'مؤسس',
  'موسس',
  'مالك',
  'صاحب',
];
const mostPeople = 10;

const quickenrichSchema = z.object({
  data: z
    .array(
      z.object({
        first_name: text,
        last_name: text,
        title: text,
        employee_linkedin: text,
        company_url: text,
      }),
    )
    .nullable(),
});
const crawl4aiSchema = z.object({
  data: z.array(
    z.object({
      name: text,
      title: text,
      linkedin_url: text,
      linkedin: text,
      company: z.object({ domain: text }).nullish(),
    }),
  ),
});
const leadoceanSchema = z.object({
  data: z.array(
    z.object({
      profile_data: z.object({ profile_url: text, profile_full_name: text }),
      contact_data: z
        .object({
          contact_current_experiences: z
            .array(z.object({ company_domain: text, job_title: text }))
            .nullish(),
        })
        .nullish(),
    }),
  ),
});
const aviatoSchema = z.object({
  founders: z.array(z.object({ fullName: text, URLs: z.object({ linkedin: text }).nullish() })),
});

function readAsked(inputs: EnrichmentInputs) {
  return readUsableInputs(inputs).domain;
}

const shared = { missStatuses: [404], throttleStatuses: [] } as const;

export const quickenrichPeopleSearch = {
  ...shared,
  endpointId: 'quickenrich.people.search',
  method: 'POST',
  toRequest: (inputs) => {
    const domain = readAsked(inputs);
    return domain === undefined
      ? null
      : {
          company_url: { include: [domain], exclude: [] },
          title: { include: askedTitles, exclude: [] },
          per_page: mostPeople,
        };
  },
  readAnswer: (body, inputs) =>
    readWith(quickenrichSchema, body, ({ data }) => ({
      kind: 'facts',
      facts: pickFounder(
        (data ?? [])
          .filter(({ company_url }) => leadsToWebsite(company_url, readAsked(inputs)))
          .map(({ employee_linkedin, first_name, last_name, title }) => ({
            name: [first_name, last_name].filter(Boolean).join(' '),
            title,
            linkedin: employee_linkedin,
          })),
      ),
    })),
} as const satisfies LookupAdapter;

export const crawl4aiPeopleSearch = {
  ...shared,
  endpointId: 'crawl4ai.people.search',
  method: 'POST',
  toRequest: (inputs) => {
    const domain = readAsked(inputs);
    return domain === undefined
      ? null
      : { where: { company: { domain }, person: { seniority: ['owner_founder'] } }, limit: 1 };
  },
  readAnswer: (body, inputs) =>
    readWith(crawl4aiSchema, body, ({ data }) => ({
      kind: 'facts',
      facts: pickFounder(
        data
          .filter(({ company }) => leadsToWebsite(company?.domain, readAsked(inputs)))
          .map(({ linkedin, linkedin_url, name, title }) => ({
            name,
            title,
            linkedin: linkedin_url ?? linkedin,
          })),
      ),
    })),
} as const satisfies LookupAdapter;

export const leadoceanPeopleSearch = {
  ...shared,
  endpointId: 'leadocean.people.search',
  method: 'GET',
  toRequest: (inputs) => {
    const domain = readAsked(inputs);
    return domain === undefined ? null : { domain, title: 'founder,owner', limit: 1 };
  },
  readAnswer: (body, inputs) =>
    readWith(leadoceanSchema, body, ({ data }) => ({
      kind: 'facts',
      facts: pickFounder(
        data.flatMap(({ contact_data, profile_data }) =>
          (contact_data?.contact_current_experiences ?? [])
            .filter(({ company_domain }) => leadsToWebsite(company_domain, readAsked(inputs)))
            .map(({ job_title }) => ({
              name: profile_data.profile_full_name,
              title: job_title,
              linkedin: profile_data.profile_url,
            })),
        ),
      ),
    })),
} as const satisfies LookupAdapter;

export const aviatoCompaniesFounders = {
  ...shared,
  endpointId: 'aviato.companies.founders',
  method: 'GET',
  toRequest: (inputs) => {
    const domain = readAsked(inputs);
    return domain === undefined ? null : { website: domain, perPage: mostPeople, page: 0 };
  },
  readAnswer: (body) =>
    readWith(aviatoSchema, body, ({ founders }) => ({
      kind: 'facts',
      facts: pickFounder(
        founders.map(({ URLs, fullName }) => ({
          name: fullName,
          title: 'founder',
          linkedin: URLs?.linkedin,
        })),
      ),
    })),
} as const satisfies LookupAdapter;
