import type { EnrichmentInputs, LookupEndpointId } from '../src/index.ts';
import type { Examples } from './store-examples.ts';

type ProfileEndpointId = Extract<LookupEndpointId, `${string}.personal`>;
type CompanyEndpointId = Extract<
  LookupEndpointId,
  | `${string}.people.search`
  | 'aviato.companies.founders'
  | 'forager.companies.tech_stack'
  | 'jobspipe.companies.technologies'
>;

const store: EnrichmentInputs = { domain: 'https://www.golden-oud.example/ar' };
const domain = 'golden-oud.example';
const link = 'https://www.linkedin.com/in/ada-example';
const profile: EnrichmentInputs = { linkedin_url: 'linkedin.com/in/Ada-Example/?trk=x' };
const founder = { founder_name: 'Ada Example', founder_linkedin: link };
const noFacts = {};

const quickPerson = (title: string, first_name = 'Ada', company_url = `https://${domain}`) => ({
  first_name,
  last_name: 'Example',
  title,
  employee_linkedin: `linkedin.com/in/${first_name}-Example`,
  company_url,
});
const crawlPerson = (title: string, company: unknown = { domain }) => ({
  name: 'Ada Example',
  title,
  linkedin_url: link,
  company,
});
const oceanPerson = (job_title: string, company_domain: string) => ({
  profile_data: { profile_url: link, profile_full_name: 'Ada Example' },
  contact_data: { contact_current_experiences: [{ company_domain, job_title }] },
});
const mailbox = (email: string | null, validation_status = 'valid') => ({
  ...{ email, validation_status },
  email_type: 'personal',
});
const tool = (name: string, jobs: number, parent_category = 'Software and tools') => ({
  technology: { name, parent_category },
  jobs,
});
const visits = (value: string) => ({ value, verification: null });

export const companyExamples: Readonly<Record<CompanyEndpointId, Examples>> = {
  'quickenrich.people.search': {
    requests: [
      [
        store,
        {
          company_url: { include: [domain], exclude: [] },
          title: {
            include: [
              'founder',
              'co-founder',
              'cofounder',
              'founding',
              'owner',
              'مؤسس',
              'موسس',
              'مالك',
              'صاحب',
            ],
            exclude: [],
          },
          per_page: 10,
        },
      ],
    ],
    found: [],
    facts: [
      {
        body: { data: [quickPerson('Owner', 'Bob'), quickPerson('Co-Founder & CEO')] },
        facts: founder,
      },
      { body: { data: [quickPerson('مؤسس ورئيس تنفيذي')] }, facts: founder },
      { body: { data: [quickPerson('Founder', 'Ada', 'other.example')] }, facts: noFacts },
      { body: { data: [] }, facts: noFacts },
      { body: { data: null }, facts: noFacts },
    ],
    missed: [],
    refused: [],
  },
  'crawl4ai.people.search': {
    requests: [
      [
        store,
        { where: { company: { domain }, person: { seniority: ['owner_founder'] } }, limit: 1 },
      ],
    ],
    found: [],
    facts: [
      { body: { data: [crawlPerson('Owner')] }, facts: founder },
      { body: { data: [crawlPerson('Store Manager')] }, facts: noFacts },
      { body: { data: [crawlPerson('Owner', null)] }, facts: noFacts },
    ],
    missed: [],
    refused: [],
  },
  'leadocean.people.search': {
    requests: [[store, { domain, title: 'founder,owner', limit: 1 }]],
    found: [],
    facts: [
      { body: { data: [oceanPerson('Founder', domain)] }, facts: founder },
      { body: { data: [oceanPerson('Founder', 'earlier.example')] }, facts: noFacts },
      { body: { data: [] }, facts: noFacts },
    ],
    missed: [],
    refused: [],
  },
  'aviato.companies.founders': {
    requests: [[store, { website: domain, perPage: 10, page: 0 }]],
    found: [],
    facts: [
      {
        body: { founders: [{ fullName: 'Ada Example', URLs: { linkedin: link } }] },
        facts: founder,
      },
      { body: { founders: [{ fullName: 'Ada Example', URLs: null }] }, facts: noFacts },
      { body: { founders: [] }, facts: noFacts },
    ],
    missed: [],
    refused: [],
  },
  'forager.companies.tech_stack': {
    requests: [[store, { domain }]],
    found: [{ body: { domain, similarweb_traffic: 18_240.4 }, ...visits('18240') }],
    missed: [{ body: { domain, similarweb_traffic: null } }, { body: { domain } }],
    refused: [{ body: { domain: 'other.example', similarweb_traffic: 90 } }],
  },
  'jobspipe.companies.technologies': {
    requests: [[store, { key: domain, tier_min: 'likely' }]],
    found: [
      {
        body: {
          company: { domain },
          data: [
            tool('Zapier', 2),
            tool('HubSpot', 9),
            tool('HubSpot', 1),
            tool('Forklift', 30, 'Equipment'),
          ],
        },
        ...visits('HubSpot, Zapier'),
      },
    ],
    missed: [
      { body: { company: { domain }, data: [] } },
      { body: { company: { domain }, data: [tool('Forklift', 30, 'Equipment')] } },
    ],
    refused: [{ body: { company: { domain: 'other.example' }, data: [tool('HubSpot', 9)] } }],
  },
};

export const profileExamples: Readonly<Record<ProfileEndpointId, Examples>> = {
  'forager.people.email.find.personal': {
    requests: [[profile, { linkedin_public_identifier: 'ada-example' }]],
    found: [
      {
        body: [
          mailbox('old_ada@yahoo.com', 'invalid'),
          mailbox('ada@acme.example'),
          mailbox('Ada_Example@Hotmail.co.uk'),
        ],
        value: 'ada_example@hotmail.co.uk',
        verification: 'verified',
      },
    ],
    missed: [{ body: [] }],
    refused: [
      { body: [mailbox('ada@acme.example')] },
      { body: [mailbox('old_ada@yahoo.com', 'invalid')] },
      { body: [mailbox(null)] },
    ],
  },
};
