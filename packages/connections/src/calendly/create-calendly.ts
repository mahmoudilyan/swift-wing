import { z } from 'zod';
import { buildUrl } from '../build-url.ts';
import { createSend } from '../http.ts';
import type { PlatformDependencies } from '../http.ts';
import { ignoreMissing } from '../ignore-missing.ts';
import { PlatformError } from '../platform-error.ts';
import type { CalendlySettings } from '../platform-settings.ts';
import type { CalendlyAccount, CalendlyMeeting, CalendlyReads } from './calendly-account.ts';
import { readCalendlyProblem } from './errors.ts';
import { createCalendlyOAuth } from './oauth.ts';
import {
  inviteeSchema,
  listChanges,
  readCalendlyId,
  scheduledEventSchema,
} from './read-meetings.ts';

const meetingsAtOnce = 20;
const inviteesAtOnce = 100;

const personSchema = z.object({
  resource: z.object({
    uri: z.string().min(1),
    name: z.string().nullish(),
    current_organization: z.string().min(1),
  }),
});

const subscriptionSchema = z.object({
  resource: z.object({
    uri: z.string().min(1),
    state: z.string(),
    retry_started_at: z.string().nullish(),
  }),
});

const paginationSchema = z.object({ next_page_token: z.string().nullish() });

const eventsSchema = z.object({
  collection: z.array(
    scheduledEventSchema.extend({
      updated_at: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
      invitees_counter: z.object({ limit: z.number() }).nullish(),
    }),
  ),
  pagination: paginationSchema,
});

const inviteesSchema = z.object({
  collection: z.array(inviteeSchema),
  pagination: paginationSchema,
});

type ScheduledEvent = z.output<typeof eventsSchema>['collection'][number];

function mayHaveChanged(
  { invitees_counter: invitees, updated_at: at }: ScheduledEvent,
  since: Date,
) {
  return at >= since || (invitees?.limit ?? 1) > 1;
}

export function createCalendly(
  settings: CalendlySettings,
  dependencies: PlatformDependencies,
): CalendlyAccount {
  const send = createSend({ platform: 'calendly', dependencies, readProblem: readCalendlyProblem });
  const addressOf = (path: string, query?: Record<string, string | undefined>) =>
    buildUrl(settings.apiUrl, path, query);

  async function readUser(accessToken: string) {
    const { data } = await send({
      operation: 'readPerson',
      url: addressOf('/users/me'),
      accessToken,
      schema: personSchema,
    });
    return data.resource;
  }

  async function readPerson(accessToken: string) {
    const { name, uri } = await readUser(accessToken);
    return { id: readCalendlyId(uri), name: name ?? undefined };
  }

  async function createSubscription({
    accessToken,
    callbackUrl,
    reads,
    signingKey,
  }: Parameters<CalendlyAccount['subscribe']>[0] & { reads: CalendlyReads }) {
    const { current_organization: organization, uri: user } = await readUser(accessToken);
    const { data } = await send({
      operation: 'subscribe',
      method: 'POST',
      url: addressOf('/webhook_subscriptions'),
      accessToken,
      json: {
        organization,
        ...(reads === 'user' ? { user } : {}),
        url: callbackUrl,
        events: ['invitee.created', 'invitee.canceled'],
        scope: reads,
        signing_key: signingKey,
      },
      schema: subscriptionSchema,
    });
    return { externalId: readCalendlyId(data.resource.uri), reads };
  }

  async function listInvitees(
    accessToken: string,
    { uri }: Pick<ScheduledEvent, 'uri'>,
    page?: string,
  ): Promise<z.output<typeof inviteeSchema>[]> {
    const { data } = await send({
      operation: 'listInvitees',
      url: addressOf(`/scheduled_events/${encodeURIComponent(readCalendlyId(uri))}/invitees`, {
        count: String(inviteesAtOnce),
        page_token: page,
      }),
      accessToken,
      schema: inviteesSchema,
    });
    const next = data.pagination.next_page_token;
    return next
      ? [...data.collection, ...(await listInvitees(accessToken, { uri }, next))]
      : data.collection;
  }

  const subscriptionAddress = (externalId: string) =>
    addressOf(`/webhook_subscriptions/${encodeURIComponent(externalId)}`);

  return {
    name: 'calendly',
    oauth: createCalendlyOAuth({ settings, dependencies, send, readPerson }),
    readPlace: async ({ accessToken }) => {
      const { id, name } = await readPerson(accessToken);
      return { id, name: name ?? id };
    },
    subscribe: async (input) => {
      try {
        return await createSubscription({ ...input, reads: 'organization' });
      } catch (error) {
        if (!(error instanceof PlatformError) || error.kind !== 'no_permission') throw error;
        return createSubscription({ ...input, reads: 'user' });
      }
    },
    readSubscription: async ({ accessToken, externalId }) => {
      try {
        const { data } = await send({
          operation: 'readSubscription',
          url: subscriptionAddress(externalId),
          accessToken,
          schema: subscriptionSchema,
        });
        const { retry_started_at: failsSince, state } = data.resource;
        return { isActive: state === 'active', isFailing: Boolean(failsSince) };
      } catch (error) {
        if (error instanceof PlatformError && error.kind === 'not_found') return undefined;
        throw error;
      }
    },
    unsubscribe: ({ accessToken, externalId }) =>
      ignoreMissing(
        send({
          operation: 'unsubscribe',
          method: 'DELETE',
          url: subscriptionAddress(externalId),
          accessToken,
          schema: z.unknown(),
        }),
      ),
    listMeetings: async ({ accessToken, page, reads, since }) => {
      const { current_organization: organization, uri: user } = await readUser(accessToken);
      const { data } = await send({
        operation: 'listMeetings',
        url: addressOf('/scheduled_events', {
          ...(reads === 'user' ? { user } : { organization }),
          min_start_time: since.toISOString(),
          sort: 'start_time:asc',
          count: String(meetingsAtOnce),
          page_token: page ?? undefined,
        }),
        accessToken,
        schema: eventsSchema,
      });
      const meetings: CalendlyMeeting[] = [];
      for (const event of data.collection.filter((found) => mayHaveChanged(found, since))) {
        const invitees = await listInvitees(accessToken, event);
        meetings.push(...invitees.flatMap((invitee) => listChanges(invitee, event, since)));
      }
      return { meetings, nextPage: data.pagination.next_page_token ?? null };
    },
  };
}
