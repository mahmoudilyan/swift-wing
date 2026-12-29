import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import type { HubspotDestination, HubspotRecord } from '../destination.ts';
import type { Send } from '../http.ts';
import { PlatformError } from '../platform-error.ts';
import type { HubspotSettings } from '../platform-settings.ts';
import { splitIntoBatches } from '../sending-limits.ts';
import { hubspotErrorSchema, searchOperation } from './errors.ts';
import type { HubspotError } from './errors.ts';

const recordsAtOnce = 100;
const searchCharacters = 2500;
const betweenSearchesMs = 250;
const companiesPerPage = 200;
const customerStage = 'customer';
const missingCategory = 'OBJECT_NOT_FOUND';
const refusedCategory = 'VALIDATION_ERROR';
const contactsPath = '/crm/objects/2026-09/contacts';
const companiesPath = '/crm/objects/2026-09/companies';

const recordSchema = z.object({
  id: z.string().min(1),
  properties: z.record(z.string(), z.string().nullable()),
});
const errorsSchema = z.array(hubspotErrorSchema).default([]);
const batchSchema = z.object({
  status: z.literal('COMPLETE'),
  results: z.array(recordSchema).default([]),
  errors: errorsSchema,
});
const linksSchema = z.object({
  status: z.literal('COMPLETE'),
  results: z
    .array(
      z.object({
        from: z.object({ id: z.string() }),
        to: z.array(z.object({ toObjectId: z.union([z.string(), z.number()]).transform(String) })),
      }),
    )
    .default([]),
  errors: errorsSchema,
});
const pageSchema = z.object({
  results: z.array(recordSchema),
  paging: z.object({ next: z.object({ after: z.string() }).optional() }).optional(),
});

type CrmRecord = z.output<typeof recordSchema>;
type Call = Pick<Parameters<Send>[0], 'operation' | 'json'> & { path: string };

function readAll<Item>(value: string | null | undefined, read: (part: string) => Item) {
  return (value ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map(read);
}

function splitIntoSearches(domains: readonly string[]) {
  const searches: string[][] = [];
  let characters = searchCharacters;
  for (const domain of domains) {
    const added = JSON.stringify(domain).length + 1;
    characters += added;
    if (characters > searchCharacters) {
      searches.push([]);
      characters = added;
    }
    searches.at(-1)?.push(domain);
  }
  return searches;
}

const lower = (text: string) => text.toLowerCase();

function isCustomer({ properties }: CrmRecord) {
  return properties['lifecyclestage'] === customerStage;
}

function assertAnswered(operation: string, errors: readonly HubspotError[]) {
  const unanswered = errors.find(({ category }) => category !== missingCategory);
  if (unanswered !== undefined) {
    throw new PlatformError({
      kind: unanswered.category === refusedCategory ? 'refused' : 'temporary',
      platform: 'hubspot',
      operation,
      platformCode: unanswered.category ?? 'incomplete_answer',
    });
  }
}

function addRecord(records: Map<string, HubspotRecord>, key: string, record: HubspotRecord) {
  const isKnownCustomer = records.get(key)?.isCustomer === true;
  records.set(key, { isCustomer: isKnownCustomer || record.isCustomer });
}

export function createFindRecords({
  settings,
  send,
}: {
  settings: HubspotSettings;
  send: Send;
}): HubspotDestination['findRecords'] {
  function createReader(accessToken: string) {
    return async <Schema extends z.ZodType>({ path, ...call }: Call, schema: Schema) => {
      const url = buildUrl(settings.apiUrl, path);
      const { data } = await send({ ...call, method: 'POST', url, accessToken, schema });
      return data;
    };
  }

  type Read = ReturnType<typeof createReader>;

  async function readBatch(
    read: Read,
    {
      operation,
      path,
      ids,
      idProperty,
      properties,
    }: {
      operation: string;
      path: string;
      ids: readonly string[];
      idProperty?: string;
      properties: readonly string[];
    },
  ) {
    const found: CrmRecord[] = [];
    for (const batch of splitIntoBatches(ids, recordsAtOnce)) {
      const inputs = batch.map((id) => ({ id }));
      const json = { idProperty, inputs, properties, propertiesWithHistory: [] };
      const { errors, results } = await read(
        { operation, path: `${path}/batch/read`, json },
        batchSchema,
      );
      assertAnswered(operation, errors);
      found.push(...results);
    }
    return found;
  }

  async function listCompaniesOf(read: Read, contacts: readonly CrmRecord[]) {
    const operation = 'readContactCompanies';
    const companiesOf = new Map<string, string[]>();
    for (const batch of splitIntoBatches(contacts, recordsAtOnce)) {
      const { errors, results } = await read(
        {
          operation,
          path: '/crm/associations/2026-09/contacts/companies/batch/read',
          json: { inputs: batch.map(({ id }) => ({ id })) },
        },
        linksSchema,
      );
      assertAnswered(operation, errors);
      for (const { from, to } of results) {
        companiesOf.set(
          from.id,
          to.map(({ toObjectId }) => toObjectId),
        );
      }
    }
    return companiesOf;
  }

  async function findPeople(read: Read, emails: readonly string[]) {
    const contacts = await readBatch(read, {
      operation: 'readContacts',
      path: contactsPath,
      ids: emails,
      idProperty: 'email',
      properties: ['email', 'hs_additional_emails', 'lifecyclestage'],
    });
    const companiesOf = await listCompaniesOf(
      read,
      contacts.filter((contact) => !isCustomer(contact)),
    );
    const companies = await readBatch(read, {
      operation: 'readCompanies',
      path: companiesPath,
      ids: [...new Set([...companiesOf.values()].flat())],
      properties: ['lifecyclestage'],
    });
    const customerIds = new Set(companies.filter(isCustomer).map(({ id }) => id));
    const people = new Map<string, HubspotRecord>();
    for (const contact of contacts) {
      const { email, hs_additional_emails: others } = contact.properties;
      const record = {
        isCustomer:
          isCustomer(contact) ||
          (companiesOf.get(contact.id) ?? []).some((id) => customerIds.has(id)),
      };
      for (const address of [...readAll(email, lower), ...readAll(others, lower)]) {
        addRecord(people, address, record);
      }
    }
    return people;
  }

  async function searchCompanies(read: Read, values: readonly string[]) {
    const found: CrmRecord[] = [];
    let after: string | undefined;
    do {
      await sleep(after === undefined ? 0 : betweenSearchesMs);
      const { paging, results } = await read(
        {
          operation: searchOperation,
          path: `${companiesPath}/search`,
          json: {
            filterGroups: [{ filters: [{ propertyName: 'domain', operator: 'IN', values }] }],
            properties: ['domain', 'lifecyclestage'],
            limit: companiesPerPage,
            after,
          },
        },
        pageSchema,
      );
      found.push(...results);
      after = paging?.next?.after;
    } while (after !== undefined);
    return found;
  }

  async function findCompanies(read: Read, domains: readonly string[]) {
    const companies = new Map<string, HubspotRecord>();
    for (const [index, batch] of splitIntoSearches(domains).entries()) {
      await sleep(index === 0 ? 0 : betweenSearchesMs);
      for (const company of await searchCompanies(read, batch)) {
        const record = { isCustomer: isCustomer(company) };
        for (const domain of readAll(company.properties['domain'], lower)) {
          addRecord(companies, domain, record);
        }
      }
    }
    return companies;
  }

  return async ({ accessToken, emails, domains }) => {
    const read = createReader(accessToken);
    return {
      people: await findPeople(read, [...new Set(emails.map(lower))]),
      companies: await findCompanies(read, [...new Set(domains.map(lower))]),
    };
  };
}
