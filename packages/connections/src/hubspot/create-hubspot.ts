import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import type { HubspotContact, HubspotContactResult, HubspotDestination } from '../destination.ts';
import { createSend } from '../http.ts';
import type { PlatformDependencies } from '../http.ts';
import { PlatformError } from '../platform-error.ts';
import type { HubspotSettings } from '../platform-settings.ts';
import { assertBatchSize } from '../sending-limits.ts';
import { hubspotErrorSchema, readHubspotProblem, readRefusal } from './errors.ts';
import type { HubspotError } from './errors.ts';
import { createFindRecords } from './find-records.ts';
import { createHubspotOAuth } from './oauth.ts';

export const hubspotBatchSize = 100;

const propertiesSchema = z.object({
  results: z.array(
    z.object({
      name: z.string(),
      label: z.string(),
      hidden: z.boolean().optional(),
      calculated: z.boolean().optional(),
      archived: z.boolean().optional(),
      modificationMetadata: z.object({ readOnlyValue: z.boolean().optional() }).optional(),
    }),
  ),
});

const upsertSchema = z.object({
  results: z
    .array(
      z.object({
        new: z.boolean().optional(),
        objectWriteTraceId: z.string().optional(),
        properties: z.record(z.string(), z.string().nullable()).default({}),
      }),
    )
    .default([]),
  errors: z.array(hubspotErrorSchema).default([]),
});

const upsertAnswerSchema = z
  .unknown()
  .transform((body) => ({ refusal: body, answer: body }))
  .pipe(z.object({ refusal: hubspotErrorSchema, answer: upsertSchema }));

type UpsertAnswer = z.output<typeof upsertSchema>;

function toInput({ traceId, email, properties }: HubspotContact) {
  const filled = Object.entries(properties).filter(([, value]) => value.trim() !== '');
  return {
    id: email,
    idProperty: 'email',
    objectWriteTraceId: traceId,
    properties: { ...Object.fromEntries(filled), email },
  };
}

function toRefusal(traceId: string, error: HubspotError): HubspotContactResult {
  return { traceId, outcome: 'refused', ...readRefusal(error) };
}

function findResult(contact: HubspotContact, { results, errors }: UpsertAnswer) {
  const { traceId, email } = contact;
  const refusal = errors.find((error) => error.context?.['objectWriteTraceId']?.includes(traceId));
  if (refusal) return toRefusal(traceId, refusal);
  const result =
    results.find(({ objectWriteTraceId }) => objectWriteTraceId === traceId) ??
    results.find(({ properties }) => properties['email']?.toLowerCase() === email.toLowerCase());
  if (!result) return undefined;
  return {
    traceId,
    outcome: result.new === true ? ('created' as const) : ('updated' as const),
    property: undefined,
    platformCode: undefined,
  };
}

export function createHubspot(
  settings: HubspotSettings,
  dependencies: PlatformDependencies,
): HubspotDestination {
  const send = createSend({
    platform: 'hubspot',
    dependencies,
    readProblem: (input) =>
      input.operation === 'upsertContacts' && input.answer.status === 400
        ? undefined
        : readHubspotProblem(input),
  });
  const { oauth, readPlace } = createHubspotOAuth({ settings, dependencies, send });

  async function sendContacts(
    accessToken: string,
    contacts: readonly HubspotContact[],
  ): Promise<readonly HubspotContactResult[]> {
    const operation = 'upsertContacts';
    const { data, status } = await send({
      operation,
      method: 'POST',
      url: buildUrl(settings.apiUrl, '/crm/objects/2026-09/contacts/batch/upsert'),
      accessToken,
      json: { inputs: contacts.map(toInput) },
      schema: upsertAnswerSchema,
    });
    if (status === 400) return resendInHalves(accessToken, contacts, data.refusal);
    const results = contacts.map((contact) => findResult(contact, data.answer));
    const found = results.filter((result) => result !== undefined);
    if (found.length === contacts.length) return found;
    throw new PlatformError({
      kind: 'temporary',
      platform: 'hubspot',
      operation,
      platformCode: 'incomplete_answer',
    });
  }

  async function resendInHalves(
    accessToken: string,
    contacts: readonly HubspotContact[],
    refusal: HubspotError,
  ): Promise<readonly HubspotContactResult[]> {
    const [first] = contacts;
    if (first && contacts.length === 1) return [toRefusal(first.traceId, refusal)];
    const middle = Math.ceil(contacts.length / 2);
    return [
      ...(await sendContacts(accessToken, contacts.slice(0, middle))),
      ...(await sendContacts(accessToken, contacts.slice(middle))),
    ];
  }

  return {
    name: 'hubspot',
    oauth,
    readPlace: ({ accessToken }) => readPlace(accessToken),
    listContactProperties: async ({ accessToken }) => {
      const { data } = await send({
        operation: 'listContactProperties',
        url: buildUrl(settings.apiUrl, '/crm/properties/2026-09/contacts'),
        accessToken,
        schema: propertiesSchema,
      });
      return data.results
        .filter(
          ({ hidden, calculated, archived, modificationMetadata }) =>
            !hidden && !calculated && !archived && !modificationMetadata?.readOnlyValue,
        )
        .map(({ name, label }) => ({ name, label }));
    },
    upsertContacts: async ({ accessToken, contacts }) => {
      assertBatchSize(contacts, hubspotBatchSize);
      return contacts.length === 0 ? [] : sendContacts(accessToken, contacts);
    },
    findRecords: createFindRecords({ settings, send }),
  };
}
