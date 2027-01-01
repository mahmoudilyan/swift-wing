import { isDeepStrictEqual } from 'node:util';
import { describe, expect, test } from 'vitest';
import { enrichmentInputs, lookupEndpointIds, providerCatalog } from '../src/index.ts';
import type { EnrichmentInputs, LookupEndpointId } from '../src/index.ts';
import { lookupAdapters } from '../src/treg/adapters/index.ts';
import { ada } from './open-test-client.ts';
import { companyExamples, profileExamples } from './owner-examples.ts';
import { storeExamples, storeInputs } from './store-examples.ts';
import type { Examples } from './store-examples.ts';

const linkedin = 'https://www.linkedin.com/in/ada-example';
const withLinkedin: EnrichmentInputs = { linkedin_url: 'linkedin.com/in/Ada-Example/?trk=x' };
const messyAda: EnrichmentInputs = {
  name: 'Dr. Ada Marie Example, PhD',
  company: ' Acme ',
  domain: 'https://www.ACME.example/about',
};

const crawlEmail = (email: unknown, name = 'Ada Example') => ({ data: { name, email } });
const tryEmail = (email: string | null, validity = 'valid', validSMTP = true) => ({
  email,
  validity,
  validSMTP,
});
const tombaEmail = (email: string | null, verification: unknown, accept_all = false) => ({
  data: { email, accept_all, verification },
});
const quickPhone = (employee_phone: string | null, employee_phone_type?: string) => ({
  success: true,
  data: { employee_phone, employee_phone_type },
});
const quickEmail = (email: string | null) => ({ success: true, data: { email } });
const leadsCompany = (org_domain: string | null, co_name: string) => ({
  ok: true,
  found: true,
  company: { org_domain, co_name },
});
const dropPerson = (name: string, title: string | null) => ({
  success: true,
  person: { name, title },
});
const phone = '+14155550123';

const examples: Readonly<Record<LookupEndpointId, Examples>> = {
  'crawl4ai.people.email.find': {
    requests: [
      [{ ...ada, ...withLinkedin }, { linkedin }],
      [messyAda, { name: 'Ada Marie Example', domain: 'acme.example' }],
    ],
    found: [
      {
        body: crawlEmail({ value: 'Ada@acme.example', status: 'valid', verified: true }),
        value: 'ada@acme.example',
        verification: 'verified',
      },
      {
        body: crawlEmail({ value: 'ada@mail.acme.example', status: 'catch_all', verified: true }),
        value: 'ada@mail.acme.example',
        verification: 'unverified',
      },
      {
        body: crawlEmail({ value: 'ada@group.example', status: 'valid', verified: true }),
        value: 'ada@group.example',
        verification: 'verified',
      },
      {
        body: crawlEmail({ value: 'ada@acme.example', status: 'valid', verified: true }, 'A. E.'),
        inputs: withLinkedin,
        value: 'ada@acme.example',
        verification: 'verified',
      },
    ],
    missed: [{ body: crawlEmail(null) }],
    refused: [
      { body: crawlEmail({ value: 'ada', status: 'valid', verified: true }) },
      { body: crawlEmail({ value: 'ada@gmail.com', status: 'valid', verified: true }) },
      { body: crawlEmail({ value: 'ada@group.example', status: 'risky', verified: false }) },
      {
        body: crawlEmail(
          { value: 'b@acme.example', status: 'valid', verified: true },
          'Bob Example',
        ),
      },
    ],
  },
  'trykitt.people.email.find': {
    requests: [
      [ada, { fullName: 'Ada Example', domain: 'acme.example', realtime: true }],
      [
        { ...ada, ...withLinkedin },
        {
          fullName: 'Ada Example',
          domain: 'acme.example',
          realtime: true,
          linkedinStandardProfileURL: linkedin,
        },
      ],
    ],
    found: [
      {
        body: tryEmail('ada@acme.example'),
        value: 'ada@acme.example',
        verification: 'verified',
      },
      {
        body: tryEmail('ada@acme.example', 'valid', false),
        value: 'ada@acme.example',
        verification: 'unverified',
      },
    ],
    missed: [{ body: tryEmail('no-results-found') }, { body: tryEmail(null) }],
    refused: [
      { body: tryEmail('ada@yahoo.com') },
      { body: tryEmail('ada@other.example', 'risky') },
    ],
  },
  'quickenrich.people.email.find': {
    requests: [
      [withLinkedin, { linkedin_url: linkedin }],
      [messyAda, { company_url: 'acme.example', first_name: 'Ada', last_name: 'Example' }],
    ],
    found: [
      {
        body: quickEmail('ada@acme.example'),
        value: 'ada@acme.example',
        verification: 'no_status',
      },
    ],
    missed: [{ body: { data: null } }, { body: quickEmail(null) }, { body: quickEmail('') }],
    refused: [{ body: quickEmail('ada@other.example') }],
  },
  'tomba.people.email.find': {
    requests: [[ada, { domain: 'acme.example', full_name: 'Ada Example' }]],
    found: [
      {
        body: tombaEmail('ada@acme.example', { status: 'valid' }),
        value: 'ada@acme.example',
        verification: 'verified',
      },
      {
        body: tombaEmail('ada@acme.example', { status: 'valid' }, true),
        value: 'ada@acme.example',
        verification: 'unverified',
      },
      {
        body: tombaEmail('ada@acme.example', null),
        value: 'ada@acme.example',
        verification: 'no_status',
      },
    ],
    missed: [{ body: tombaEmail(null, null) }],
    refused: [{ body: tombaEmail('ada@other.example', null) }],
  },
  'blitzapi.people.phone.find': {
    requests: [[withLinkedin, { person_linkedin_url: linkedin }]],
    found: [
      { body: { found: true, phone }, value: phone, verification: 'no_status' },
      {
        body: { found: true, phone: '0049 30 123456' },
        value: '+4930123456',
        verification: 'no_status',
      },
      {
        body: { found: true, phone: '(415) 555-0123' },
        value: '4155550123',
        verification: 'no_status',
      },
    ],
    missed: [{ body: { found: false } }],
    refused: [{ body: { found: true, phone: '12345' } }, { body: { found: true } }],
  },
  'quickenrich.people.phone.find': {
    requests: [
      [withLinkedin, { linkedin_url: linkedin }],
      [ada, { company_url: 'acme.example', first_name: 'Ada', last_name: 'Example' }],
    ],
    found: [{ body: quickPhone(phone, 'mobile'), value: phone, verification: 'no_status' }],
    missed: [{ body: { data: null } }, { body: quickPhone(null) }, { body: quickPhone('') }],
    refused: [{ body: quickPhone(phone, 'landline') }, { body: quickPhone('call me') }],
  },
  'aiark.people.phone.find': {
    requests: [
      [withLinkedin, { linkedin }],
      [ada, { domain: 'acme.example', name: 'Ada Example' }],
    ],
    found: [
      {
        body: { data: { data: [['+1 415 555 0123'], ['+1 415 555 0199']] } },
        value: phone,
        verification: 'no_status',
      },
    ],
    missed: [{ body: { data: null } }, { body: { data: { data: [] } } }],
    refused: [{ body: { data: { data: [['1234567890123456']] } } }],
  },
  'hunter.domain-finder': {
    requests: [[messyAda, { company: 'Acme', limit: '10' }]],
    found: [
      {
        body: {
          data: [
            { domain: 'acmee.example', company_name: 'Acme', email_count: 2 },
            { domain: 'other.example', company_name: 'Acme Foods', email_count: 900 },
            { domain: 'www.acme-group.example', company_name: 'ACME Inc.', email_count: 120 },
            { domain: 'acme.example', company_name: 'Acme GmbH', email_count: 120 },
          ],
        },
        value: 'acme.example',
        verification: null,
      },
    ],
    missed: [
      { body: { data: [] } },
      { body: { data: [{ domain: 'other.example', company_name: 'Other' }] } },
    ],
    refused: [],
  },
  'getleadsio.companies.enrich': {
    requests: [[ada, { company_name: 'Acme' }]],
    found: [
      { body: leadsCompany('acme.example', 'Acme Ltd'), value: 'acme.example', verification: null },
    ],
    missed: [{ body: { ok: true, found: false } }],
    refused: [
      { body: leadsCompany('other.example', 'Other') },
      { body: leadsCompany(null, 'Acme') },
    ],
  },
  'crawl4ai.people.enrich': {
    requests: [
      [withLinkedin, { linkedin }],
      [ada, { name: 'Ada Example', domain: 'acme.example' }],
    ],
    found: [
      {
        body: { data: { name: 'ÁDA M. Example', title: ' Head of Sales ' } },
        value: 'Head of Sales',
        verification: null,
      },
    ],
    missed: [],
    refused: [
      { body: { data: { name: 'Bob Example', title: 'Head of Sales' } } },
      { body: { data: { name: 'Ada', title: 'Head of Sales' } } },
      { body: { data: { name: 'Ada Example', title: ' ' } } },
      { body: { data: { name: 'Ada Example', title: 'x'.repeat(201) } } },
    ],
  },
  'dropleads.people.enrich': {
    requests: [
      [withLinkedin, { linkedin_url: linkedin }],
      [
        { name: 'Ada Example', domain: 'acme.example' },
        { name: 'Ada Example', domain: 'acme.example' },
      ],
      [
        { name: 'Ada Example', company: 'Acme' },
        { name: 'Ada Example', organization_name: 'Acme' },
      ],
      [ada, { name: 'Ada Example', organization_name: 'Acme', domain: 'acme.example' }],
    ],
    found: [
      {
        body: dropPerson('Ada Example', 'Head of Sales'),
        value: 'Head of Sales',
        verification: null,
      },
    ],
    missed: [{ body: { success: true, person: null } }],
    refused: [
      { body: dropPerson('Bob Example', 'CEO') },
      { body: dropPerson('Ada Example', null) },
    ],
  },
  ...storeExamples,
  ...companyExamples,
  ...profileExamples,
};
const isAboutStore = (endpointId: LookupEndpointId) =>
  endpointId in storeExamples || endpointId in companyExamples;

describe.each(lookupEndpointIds)('%s', (endpointId) => {
  const adapter = lookupAdapters[endpointId];
  const { facts = [], found, missed, refused, requests } = examples[endpointId];
  const asked = isAboutStore(endpointId) ? storeInputs : ada;

  test('builds a request for every accepted input', () => {
    for (const [inputs, request] of requests) {
      expect(adapter.toRequest(inputs)).toEqual(request);
    }
  });

  test('builds no request without usable inputs', () => {
    for (const inputs of [
      {},
      { name: 'Ada', company: '-', domain: 'acme', linkedin_url: 'ada', country: 'Atlantis' },
      { instagram: 'https://golden-oud.example/', tiktok: 'https://instagram.com/golden' },
    ]) {
      expect(adapter.toRequest(inputs)).toBeNull();
    }
  });

  test('accepts exactly the inputs the catalog promises', () => {
    const step = Object.values(providerCatalog)
      .flat()
      .find((candidate) => candidate.endpointId === endpointId);
    const complete = { ...ada, ...withLinkedin, ...storeInputs };
    for (let choice = 0; choice < 2 ** enrichmentInputs.length; choice += 1) {
      const names = enrichmentInputs.filter((_, index) => (choice & (1 << index)) !== 0);
      const inputs = Object.fromEntries(names.map((name) => [name, complete[name]]));
      const isAccepted = step?.accepts.some((alternative) =>
        alternative.every((name) => names.includes(name)),
      );
      expect(adapter.toRequest(inputs) !== null).toBe(isAccepted);
    }
  });

  test('reads a found value', () => {
    for (const { body, inputs = asked, value, verification } of found) {
      expect(adapter.readAnswer(body, inputs)).toEqual({ kind: 'found', value, verification });
    }
  });

  test('reads what is known about a company', () => {
    for (const { body, facts: known, inputs = asked } of facts) {
      expect(adapter.readAnswer(body, inputs)).toEqual({ kind: 'facts', facts: known });
    }
  });

  test('tells a miss from a refused value', () => {
    for (const { body, inputs = asked } of missed) {
      expect(adapter.readAnswer(body, inputs)).toEqual({ kind: 'not_found' });
    }
    for (const { body, inputs = asked } of refused) {
      expect(adapter.readAnswer(body, inputs)).toEqual({ kind: 'rejected' });
    }
  });

  test('never throws on an unreadable answer', () => {
    const bodies = [undefined, null, 'busy', [], {}, { data: 1, person: 1, email: 1 }];
    const isMiss = (body: unknown) => missed.some((known) => isDeepStrictEqual(known.body, body));
    for (const body of bodies.filter((candidate) => !isMiss(candidate))) {
      expect(adapter.readAnswer(body, asked)).toEqual({ kind: 'unreadable' });
    }
  });
});
