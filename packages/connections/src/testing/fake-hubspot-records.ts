import { z } from 'zod';
import { readJsonBody } from './fake-http.ts';
import type { FakeAnswer, FakeRequest, FakeRoute } from './fake-http.ts';

export type FakeCompany = { domain: string; stage?: string };
export type FakeContactLink = { email: string; domain: string };
export type FakeContactRecord = Readonly<Record<string, string>>;

const inputsSchema = z.array(z.object({ id: z.string().min(1) })).min(1);
const batchSchema = z.object({
  idProperty: z.literal('email').optional(),
  inputs: inputsSchema.max(100),
  properties: z.array(z.string()),
  propertiesWithHistory: z.array(z.string()),
});
const linksSchema = z.object({ inputs: inputsSchema.max(1000) });
const searchSchema = z.object({
  filterGroups: z
    .array(
      z.object({
        filters: z
          .array(
            z.object({
              propertyName: z.literal('domain'),
              operator: z.literal('IN'),
              values: z.array(z.string().toLowerCase()).min(1),
            }),
          )
          .length(1),
      }),
    )
    .length(1),
  properties: z.array(z.string()),
  limit: z.number().int().min(1).max(200),
  after: z.string().optional(),
});
const mostSearchCharacters = 3000;

const refused: FakeAnswer = {
  status: 400,
  body: { status: 'error', category: 'VALIDATION_ERROR', message: 'Fake HubSpot' },
};

function missing(ids: readonly string[]) {
  return ids.length === 0
    ? {}
    : {
        numErrors: ids.length,
        errors: [
          {
            status: 'error',
            category: 'OBJECT_NOT_FOUND',
            message: 'Could not get some objects',
            context: { ids },
          },
        ],
      };
}

function answerBatch(results: readonly unknown[], notFound: readonly string[]): FakeAnswer {
  return {
    status: notFound.length === 0 ? 200 : 207,
    body: { status: 'COMPLETE', results, ...missing(notFound) },
  };
}

function choose(record: FakeContactRecord, names: readonly string[]) {
  return Object.fromEntries(names.map((name) => [name, record[name] ?? null]));
}

export function createFakeHubspotRecords(contacts: ReadonlyMap<string, FakeContactRecord>) {
  const companies: FakeCompany[] = [];
  const links: FakeContactLink[] = [];
  const refusedKeys: string[] = [];

  const readCompanyId = (company: FakeCompany) => String(900_000 + companies.indexOf(company));

  function describeCompany(company: FakeCompany, names: readonly string[]) {
    const { domain, stage = 'lead' } = company;
    return {
      id: readCompanyId(company),
      properties: choose({ domain, lifecyclestage: stage }, names),
    };
  }

  function findContact(email: string) {
    const own = contacts.get(email.toLowerCase());
    return (
      own ??
      [...contacts.values()].find(({ hs_additional_emails: others }) =>
        others?.split(';').includes(email.toLowerCase()),
      )
    );
  }

  function readContacts(request: FakeRequest): FakeAnswer {
    const batch = readJsonBody(request, batchSchema);
    if (batch?.idProperty === undefined) return refused;
    if (batch.inputs.some(({ id }) => refusedKeys.includes(id))) return refused;
    const found = batch.inputs.map(({ id }) => ({ id, contact: findContact(id) }));
    return answerBatch(
      found.flatMap(({ contact }) =>
        contact === undefined
          ? []
          : [{ id: contact['email'], properties: choose(contact, batch.properties) }],
      ),
      found.flatMap(({ contact, id }) => (contact === undefined ? [id] : [])),
    );
  }

  function readLinks(request: FakeRequest): FakeAnswer {
    const batch = readJsonBody(request, linksSchema);
    if (!batch) return refused;
    const found = batch.inputs.map(({ id }) => ({
      id,
      to: companies
        .filter(({ domain }) => links.some((link) => link.email === id && link.domain === domain))
        .map((company) => ({ toObjectId: Number(readCompanyId(company)), associationTypes: [] })),
    }));
    return answerBatch(
      found.flatMap(({ id, to }) => (to.length === 0 ? [] : [{ from: { id }, to }])),
      found.flatMap(({ id, to }) => (to.length === 0 ? [id] : [])),
    );
  }

  function readCompanies(request: FakeRequest): FakeAnswer {
    const batch = readJsonBody(request, batchSchema);
    if (!batch) return refused;
    const found = batch.inputs.map(({ id }) => ({
      id,
      company: companies.find((company) => readCompanyId(company) === id),
    }));
    return answerBatch(
      found.flatMap(({ company }) =>
        company === undefined ? [] : [describeCompany(company, batch.properties)],
      ),
      found.flatMap(({ company, id }) => (company === undefined ? [id] : [])),
    );
  }

  function searchCompanies(request: FakeRequest): FakeAnswer {
    const search = readJsonBody(request, searchSchema);
    if (!search || request.body.length > mostSearchCharacters) return refused;
    const wanted = search.filterGroups.flatMap(({ filters }) =>
      filters.flatMap(({ values }) => values),
    );
    if (wanted.some((domain) => refusedKeys.includes(domain))) return refused;
    const found = companies.filter(({ domain }) => wanted.includes(domain));
    const start = Number(search.after ?? 0);
    const end = start + search.limit;
    return {
      status: 200,
      body: {
        total: found.length,
        results: found.slice(start, end).map((one) => describeCompany(one, search.properties)),
        ...(end < found.length ? { paging: { next: { after: String(end) } } } : {}),
      },
    };
  }

  const routes: readonly (FakeRoute & { scope: string })[] = [
    {
      scope: 'crm.objects.contacts.read',
      method: 'POST',
      path: /^\/crm\/objects\/2026-09\/contacts\/batch\/read$/,
      answer: readContacts,
    },
    {
      scope: 'crm.objects.companies.read',
      method: 'POST',
      path: /^\/crm\/associations\/2026-09\/contacts\/companies\/batch\/read$/,
      answer: readLinks,
    },
    {
      scope: 'crm.objects.companies.read',
      method: 'POST',
      path: /^\/crm\/objects\/2026-09\/companies\/batch\/read$/,
      answer: readCompanies,
    },
    {
      scope: 'crm.objects.companies.read',
      method: 'POST',
      path: /^\/crm\/objects\/2026-09\/companies\/search$/,
      answer: searchCompanies,
    },
  ];

  return { companies, links, refusedKeys, routes };
}

export type FakeHubspotRecords = ReturnType<typeof createFakeHubspotRecords>;
