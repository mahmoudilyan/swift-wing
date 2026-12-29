import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { signCalendlyMessage } from '../calendly/verify-signature.ts';
import { readForm, readJsonBody } from './fake-http.ts';
import type { FakeAnswer, FakeRequest, FakeRoute } from './fake-http.ts';
import type { FakeGrant, FakeSignIns } from './fake-sign-ins.ts';

const realAddress = 'https://api.calendly.com';
const organization = `${realAddress}/organizations/kestrel`;
const messageEvents = ['invitee.created', 'invitee.canceled'] as const;

const newSubscriptionSchema = z.object({
  url: z.url(),
  events: z.array(z.enum(messageEvents)).min(1),
  organization: z.literal(organization),
  user: z.string().optional(),
  scope: z.enum(['organization', 'user']),
  signing_key: z.string().min(1),
});
type NewSubscription = z.output<typeof newSubscriptionSchema>;

export type FakeSubscription = NewSubscription & {
  id: string;
  state: 'active' | 'disabled';
  retryStartedAt: string | null;
};

export type FakeBooking = {
  inviteeId: string;
  eventId: string;
  email: string;
  name: string;
  meetingType: string;
  startsAt: string;
  bookedAt: string;
  cancelledAt: string | null;
  isMoved: boolean;
  movedFrom: string | null;
  places: number;
};

function fail(status: number, title: string): FakeAnswer {
  return { status, body: { title, message: 'Fake Calendly' } };
}

function writeUser({ person }: FakeGrant) {
  return `${realAddress}/users/${person.id}`;
}

function writeInvitee({ eventId, inviteeId }: Pick<FakeBooking, 'eventId' | 'inviteeId'>) {
  return `${realAddress}/scheduled_events/${eventId}/invitees/${inviteeId}`;
}

function describeEvent({ eventId, meetingType, places, startsAt, ...booking }: FakeBooking) {
  return {
    uri: `${realAddress}/scheduled_events/${eventId}`,
    name: meetingType,
    status: booking.cancelledAt === null ? 'active' : 'canceled',
    start_time: startsAt,
    created_at: booking.bookedAt,
    updated_at: booking.cancelledAt ?? booking.bookedAt,
    invitees_counter: { total: 1, active: 1, limit: places },
    location: { type: 'physical', location: 'A secret place' },
  };
}

function describeInvitee(booking: FakeBooking) {
  const { cancelledAt, movedFrom } = booking;
  return {
    uri: writeInvitee(booking),
    email: booking.email,
    name: booking.name,
    status: cancelledAt === null ? 'active' : 'canceled',
    created_at: booking.bookedAt,
    rescheduled: booking.isMoved,
    old_invitee:
      movedFrom === null ? null : writeInvitee({ eventId: 'earlier', inviteeId: movedFrom }),
    new_invitee: booking.isMoved ? writeInvitee({ eventId: 'later', inviteeId: 'later' }) : null,
    questions_and_answers: [{ question: 'Budget?', answer: 'A secret answer', position: 0 }],
    text_reminder_number: '+1 202 555 0114',
    ...(cancelledAt === null
      ? {}
      : { cancellation: { created_at: cancelledAt, reason: 'A secret reason' } }),
  };
}

function takePage<Item>(items: readonly Item[], { query }: FakeRequest) {
  const from = Number(query.get('page_token') ?? 0);
  const until = from + Number(query.get('count') ?? 20);
  const next = until < items.length ? String(until) : null;
  return { page: items.slice(from, until), pagination: { next_page_token: next } };
}

export function createFakeCalendly({ signIns, now }: { signIns: FakeSignIns; now: () => Date }) {
  const subscriptions = new Map<string, FakeSubscription>();
  const bookings: FakeBooking[] = [];
  const rules = { isAdmin: true };

  function describeSubscription({ id, retryStartedAt, scope, state, url }: FakeSubscription) {
    return {
      resource: {
        ...{ callback_url: url, state, scope, retry_started_at: retryStartedAt },
        uri: `${realAddress}/webhook_subscriptions/${id}`,
      },
    };
  }

  function answerIfSignedIn(
    scope: string,
    answer: (request: FakeRequest, grant: FakeGrant, part: string) => FakeAnswer,
  ): FakeRoute['answer'] {
    return (request, part = '') => {
      const { grant } = signIns.readAccessToken(request.accessToken);
      if (grant === undefined) return fail(401, 'Unauthenticated');
      return grant.scopes.includes(scope)
        ? answer(request, grant, part)
        : fail(403, 'Permission Denied');
    };
  }

  function hasAppKeys({ headers }: FakeRequest) {
    const { clientId, clientSecret } = signIns.keys;
    const expected = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    return headers['authorization'] === `Basic ${expected}`;
  }

  function giveTokens(request: FakeRequest): FakeAnswer {
    const form = readForm(request);
    if (!hasAppKeys(request) || form.get('client_id') !== signIns.keys.clientId) {
      return { status: 401, body: { error: 'invalid_client' } };
    }
    const isRefresh = form.get('grant_type') === 'refresh_token';
    const grant = isRefresh ? undefined : signIns.exchangeCode(form);
    const tokens = isRefresh
      ? signIns.refresh(form.get('refresh_token'))
      : grant && signIns.issue(grant);
    if (!tokens) return { status: 400, body: { error: 'invalid_grant' } };
    return {
      status: 200,
      body: {
        token_type: 'Bearer',
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken,
        expires_in: tokens.accessTokenSeconds,
        scope: tokens.grant.scopes.join(' '),
        owner: writeUser(tokens.grant),
        organization,
      },
    };
  }

  function subscribe(request: FakeRequest, grant: FakeGrant): FakeAnswer {
    const wanted = readJsonBody(request, newSubscriptionSchema);
    if (!wanted) return fail(400, 'Invalid Argument');
    const isOwn = wanted.scope === 'user' && wanted.user === writeUser(grant);
    if (!isOwn && (wanted.scope === 'user' || !rules.isAdmin)) {
      return fail(403, 'Permission Denied');
    }
    if ([...subscriptions.values()].some(({ url }) => url === wanted.url)) {
      return fail(409, 'Already Exists');
    }
    const id = randomUUID();
    const made: FakeSubscription = { ...wanted, id, state: 'active', retryStartedAt: null };
    subscriptions.set(id, made);
    return { status: 201, body: describeSubscription(made) };
  }

  function listEvents(request: FakeRequest, grant: FakeGrant): FakeAnswer {
    const { query } = request;
    const isOwn = query.get('user') === writeUser(grant) && !query.has('organization');
    if (!isOwn && !(rules.isAdmin && query.get('organization') === organization)) {
      return fail(403, 'Permission Denied');
    }
    const from = Date.parse(query.get('min_start_time') ?? '');
    const found = bookings
      .filter(({ startsAt }) => Date.parse(startsAt) >= from)
      .toSorted((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
    const { page, pagination } = takePage(found, request);
    return { status: 200, body: { collection: page.map(describeEvent), pagination } };
  }

  const routes: readonly FakeRoute[] = [
    { method: 'GET', path: /^\/oauth\/authorize$/, answer: signIns.openSignInPage },
    { method: 'POST', path: /^\/oauth\/token$/, answer: giveTokens },
    {
      method: 'POST',
      path: /^\/oauth\/revoke$/,
      answer: (request) => {
        const form = readForm(request);
        if (!signIns.hasAppKeys(form)) return { status: 403 };
        const grant = signIns.findGrant(form.get('token'));
        signIns.revoke(({ id }) => id === grant?.id);
        return { status: 200, body: {} };
      },
    },
    {
      method: 'GET',
      path: /^\/users\/me$/,
      answer: answerIfSignedIn('users:read', (_request, grant) => ({
        status: 200,
        body: {
          resource: {
            uri: writeUser(grant),
            name: grant.person.name,
            email: grant.person.email,
            current_organization: organization,
          },
        },
      })),
    },
    {
      method: 'POST',
      path: /^\/webhook_subscriptions$/,
      answer: answerIfSignedIn('webhooks:write', subscribe),
    },
    {
      method: 'GET',
      path: /^\/webhook_subscriptions\/([^/]+)$/,
      answer: answerIfSignedIn('webhooks:write', (_request, _grant, id) => {
        const found = subscriptions.get(id);
        return found === undefined
          ? fail(404, 'Resource Not Found')
          : { status: 200, body: describeSubscription(found) };
      }),
    },
    {
      method: 'DELETE',
      path: /^\/webhook_subscriptions\/([^/]+)$/,
      answer: answerIfSignedIn('webhooks:write', (_request, _grant, id) =>
        subscriptions.delete(id) ? { status: 204 } : fail(404, 'Resource Not Found'),
      ),
    },
    {
      method: 'GET',
      path: /^\/scheduled_events$/,
      answer: answerIfSignedIn('scheduled_events:read', listEvents),
    },
    {
      method: 'GET',
      path: /^\/scheduled_events\/([^/]+)\/invitees$/,
      answer: answerIfSignedIn('scheduled_events:read', (request, _grant, id) => {
        const { page, pagination } = takePage(
          bookings.filter(({ eventId }) => eventId === id),
          request,
        );
        return { status: 200, body: { collection: page.map(describeInvitee), pagination } };
      }),
    },
  ];

  function book(change: Partial<FakeBooking> = {}): FakeBooking {
    const booking = {
      ...{ inviteeId: randomUUID(), eventId: randomUUID(), places: 1 },
      ...{ email: 'noor@haddad.example', name: 'Noor Haddad', meetingType: 'Intro call' },
      startsAt: new Date(now().getTime() + 3 * 24 * 60 * 60_000).toISOString(),
      bookedAt: now().toISOString(),
      ...{ cancelledAt: null, isMoved: false, movedFrom: null },
      ...change,
    };
    bookings.push(booking);
    return booking;
  }

  function writeMessage(booking: FakeBooking, event: (typeof messageEvents)[number]) {
    return JSON.stringify({
      event,
      created_at: now().toISOString(),
      created_by: `${realAddress}/users/7301`,
      payload: { ...describeInvitee(booking), scheduled_event: describeEvent(booking) },
    });
  }

  return {
    routes,
    controls: {
      rules,
      bookings,
      book,
      writeMessage,
      sign: (body: string, signingKey: string, at = now()) => {
        const sentAt = Math.floor(at.getTime() / 1000);
        const signature = signCalendlyMessage({ body: Buffer.from(body), sentAt }, signingKey);
        return `t=${String(sentAt)},v1=${signature.toString('hex')}`;
      },
      listSubscriptions: () => [...subscriptions.values()],
      changeSubscription: (
        id: string,
        change: Partial<Pick<FakeSubscription, 'retryStartedAt' | 'state'>>,
      ) => {
        const found = subscriptions.get(id);
        if (found) Object.assign(found, change);
      },
    },
  };
}
