import { providerCatalog } from '../provider-catalog.ts';
import type { LookupEndpointId } from '../provider-catalog.ts';
import type { ProviderAnswer } from './answers.ts';
import { readSamplePrice } from './endpoints.ts';
import type { EmailCheckId, OwnerSourceId, Parameters, StoreSourceId } from './endpoints.ts';
import {
  findSampleCompany,
  findSamplePerson,
  readAskedDomain,
  readBytes,
  readParameter,
} from './sample-person.ts';
import type { FoundSample } from './sample-person.ts';

type CompanyEndpointId = 'hunter.domain-finder' | 'getleadsio.companies.enrich';
type PersonEndpointId = Exclude<
  LookupEndpointId,
  CompanyEndpointId | OwnerSourceId | StoreSourceId
>;
type Reply = { status?: number; body: unknown };
type Replies = { found: (person: FoundSample) => unknown; miss: Reply };

const firstStepLimit = 115;
const laterStepLimit = 100;
const validEmailLimit = 200;
const catchAllLimit = 230;
const verifiedLimit = 192;
const checkedAt = '2026-01-01T00:00:00.000Z';
const firstSteps: ReadonlySet<string> = new Set(
  Object.values(providerCatalog).map((steps) => steps[0]?.endpointId ?? ''),
);

function isVerified({ email }: FoundSample) {
  return readBytes(email).readUInt8(0) < verifiedLimit;
}

function buildUrl({ slug }: FoundSample) {
  return `https://www.linkedin.com/in/${encodeURIComponent(slug)}`;
}

const replies: Readonly<Record<PersonEndpointId, Replies>> = {
  'crawl4ai.people.email.find': {
    found: (person) => ({
      data: {
        id: person.key,
        name: person.name,
        email: {
          value: person.email,
          status: isVerified(person) ? 'valid' : 'catch_all',
          verified: isVerified(person),
          checked_at: checkedAt,
          kind: 'work',
        },
      },
      meta: {},
    }),
    miss: { status: 404, body: { error: 'not_found' } },
  },
  'trykitt.people.email.find': {
    found: (person) => ({
      jobId: person.key,
      fullName: person.name,
      domain: person.domain,
      email: person.email,
      validIdentity: true,
      validSMTP: true,
      validity: isVerified(person) ? 'valid' : 'risky',
      credits: { jobCredits: 0.005 },
    }),
    miss: { body: { email: 'no-results-found' } },
  },
  'quickenrich.people.email.find': {
    found: ({ email, name }) => ({
      success: true,
      code: 200,
      data: {
        first_name: name.split(' ')[0],
        last_name: name.split(' ').at(-1),
        email,
      },
      meta: { credits_used: 1 },
    }),
    miss: { body: { success: true, code: 200, data: null } },
  },
  'tomba.people.email.find': {
    found: (person) => ({
      data: {
        email: person.email,
        full_name: person.name,
        score: 97,
        accept_all: !isVerified(person),
        verification: { date: checkedAt, status: 'valid' },
        sources: [],
      },
    }),
    miss: { body: { data: { email: null } } },
  },
  'blitzapi.people.phone.find': {
    found: ({ phone }) => ({ found: true, phone, fair_usage: { records_used: 1 } }),
    miss: { body: { found: false } },
  },
  'quickenrich.people.phone.find': {
    found: ({ phone }) => ({
      success: true,
      data: { employee_phone: phone, employee_phone_type: 'mobile', country_code: 'US' },
      meta: { credits_used: 1 },
    }),
    miss: { body: { success: true, data: null } },
  },
  'aiark.people.phone.find': {
    found: (person) => ({
      status: 'done',
      error: null,
      data: { id: person.key, linkedin: buildUrl(person), data: [[person.phone]] },
    }),
    miss: { body: { status: 'done', error: null, data: null } },
  },
  'crawl4ai.people.enrich': {
    found: (person) => ({
      data: {
        name: person.name,
        title: person.title,
        linkedin_url: buildUrl(person),
        company: { name: person.companyName, domain: person.domain },
      },
    }),
    miss: { status: 404, body: { error: 'not_found' } },
  },
  'dropleads.people.enrich': {
    found: (person) => ({
      success: true,
      person: {
        name: person.name,
        title: person.title,
        organization_name: person.companyName,
        organization_domain: person.domain,
        linkedin_url: buildUrl(person),
      },
      credits_consumed: 1,
    }),
    miss: { status: 400, body: { success: false } },
  },
};

export function answerPerson(
  endpointId: PersonEndpointId,
  parameters: Parameters,
  isAlwaysMissed: boolean,
): ProviderAnswer {
  const person = findSamplePerson(parameters);
  const limit = firstSteps.has(endpointId) ? firstStepLimit : laterStepLimit;
  const isFound = !isAlwaysMissed && readBytes(endpointId + person.key).readUInt8(0) < limit;
  const { found, miss } = replies[endpointId];
  return isFound
    ? {
        status: 200,
        body: found(person),
        costMicros: readSamplePrice(endpointId),
        isMiss: false,
      }
    : { status: miss.status ?? 200, body: miss.body, costMicros: 0, isMiss: true };
}

export function answerCompany(
  endpointId: CompanyEndpointId,
  parameters: Parameters,
): ProviderAnswer {
  const { domain, name } = findSampleCompany(
    readParameter(parameters, 'company', 'company_name', 'domain') ?? '',
  );
  const body =
    endpointId === 'hunter.domain-finder'
      ? { data: [{ domain, company_name: name, email_count: 120 }], meta: {} }
      : { ok: true, found: true, company: { org_domain: domain, co_name: name } };
  return { status: 200, body, costMicros: readSamplePrice(endpointId), isMiss: false };
}

const emailResults = {
  valid: { main: 'valid', spare: 'ok', isSpareFree: false },
  catch_all: { main: 'catch_all', spare: 'catch_all', isSpareFree: true },
  invalid: { main: 'invalid', spare: 'invalid', isSpareFree: false },
} as const;

function chooseEmailResult(email: string) {
  const byte = readBytes(email).readUInt8(1);
  if (byte < validEmailLimit) {
    return emailResults.valid;
  }
  return byte < catchAllLimit ? emailResults.catch_all : emailResults.invalid;
}

export function answerEmailCheck(
  endpointId: EmailCheckId,
  parameters: Parameters,
  isAlwaysMissed: boolean,
): ProviderAnswer {
  const email = readParameter(parameters, 'email') ?? '';
  const isSample = readAskedDomain(parameters)?.endsWith('.example') === true;
  if (!isSample || isAlwaysMissed) {
    return { status: 200, body: { email, result: 'unknown' }, costMicros: 0, isMiss: false };
  }
  const { isSpareFree, main, spare } = chooseEmailResult(email);
  const isMain = endpointId === 'millionphones.people.email.verify';
  return {
    status: 200,
    body: { email, result: isMain ? main : spare },
    costMicros: isSpareFree && !isMain ? 0 : readSamplePrice(endpointId),
    isMiss: false,
  };
}
