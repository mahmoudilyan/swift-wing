import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { startFakeSession } from '../testing/start-fake-session.ts';
import type { FakeSession } from '../testing/start-fake-session.ts';
import { readCalendlyMessage } from './read-meetings.ts';
import { isCalendlySignature } from './verify-signature.ts';

const minute = 60_000;
const day = 24 * 60 * minute;

let session: FakeSession;
let accessToken = '';

beforeAll(async () => {
  session = await startFakeSession();
  accessToken = (await session.signIn('calendly')).tokens.accessToken;
});

beforeEach(() => {
  session.fake.clearInterruptions();
  session.fake.calendly.rules.isAdmin = true;
  session.fake.calendly.bookings.length = 0;
});

afterAll(async () => {
  await session.fake.stop();
});

function ago(ms: number) {
  return new Date(session.clock.now().getTime() - ms);
}

function subscribe(name: string) {
  return session.calendly.subscribe({
    accessToken,
    callbackUrl: `https://app.example.com/webhooks/calendly/${name}`,
    signingKey: `key of ${name}`,
  });
}

async function listMeetings(since = ago(day), reads: 'organization' | 'user' = 'organization') {
  const list = (page: string | null) =>
    session.calendly.listMeetings({ accessToken, reads, since, page });
  const first = await list(null);
  const second = first.nextPage === null ? undefined : await list(first.nextPage);
  return { pages: second ? 2 : 1, meetings: [...first.meetings, ...(second?.meetings ?? [])] };
}

test('names the person that connected', async () => {
  await expect(session.calendly.readPlace({ accessToken })).resolves.toEqual({
    id: '7301',
    name: 'Ines Falk',
  });
});

describe('messages', () => {
  test('an admin of the organisation hears every meeting', async () => {
    const made = await subscribe('admin');
    expect(made.reads).toBe('organization');
    expect(session.fake.calendly.listSubscriptions()).toContainEqual(
      expect.objectContaining({
        id: made.externalId,
        events: ['invitee.created', 'invitee.canceled'],
        scope: 'organization',
        signing_key: 'key of admin',
      }),
    );
  });

  test('everybody else hears their own meetings', async () => {
    session.fake.calendly.rules.isAdmin = false;
    const made = await subscribe('member');
    expect(made.reads).toBe('user');
    expect(session.fake.calendly.listSubscriptions().at(-1)).toMatchObject({
      scope: 'user',
      user: 'https://api.calendly.com/users/7301',
    });
  });

  test('passes on a refusal and a lost answer', async () => {
    await subscribe('twice');
    await expect(subscribe('twice')).rejects.toMatchObject({ kind: 'refused' });
    const path = /webhook_subscriptions$/;
    session.fake.interrupt({ platform: 'calendly', path, answer: 'connection_lost' });
    await expect(subscribe('lost')).rejects.toMatchObject({ kind: 'temporary' });
  });

  test('says whether they are on, failing or gone', async () => {
    const { externalId } = await subscribe('state');
    const read = () => session.calendly.readSubscription({ accessToken, externalId });
    await expect(read()).resolves.toEqual({ isActive: true, isFailing: false });
    const { changeSubscription } = session.fake.calendly;
    changeSubscription(externalId, { retryStartedAt: ago(minute).toISOString() });
    await expect(read()).resolves.toEqual({ isActive: true, isFailing: true });
    changeSubscription(externalId, { state: 'disabled' });
    await expect(read()).resolves.toEqual({ isActive: false, isFailing: true });
    await session.calendly.unsubscribe({ accessToken, externalId });
    await expect(read()).resolves.toBeUndefined();
    await expect(
      session.calendly.unsubscribe({ accessToken, externalId }),
    ).resolves.toBeUndefined();
  });

  test('a message of the fake is signed and can be read', () => {
    const { book, sign, writeMessage } = session.fake.calendly;
    const booking = book();
    const body = writeMessage(booking, 'invitee.created');
    const signingKey = 'key';
    const header = sign(body, signingKey);
    const now = session.clock.now();
    expect(isCalendlySignature({ header, body: Buffer.from(body), signingKey, now })).toBe(true);
    expect(readCalendlyMessage(body)).toMatchObject({
      meeting: { inviteeId: booking.inviteeId, email: 'noor@haddad.example' },
    });
  });
});

describe('meetings that were missed', () => {
  test('reads bookings and cancellations since a moment, over many pages', async () => {
    const { book } = session.fake.calendly;
    const old = book({ bookedAt: ago(3 * day).toISOString() });
    const cancelledAt = ago(minute).toISOString();
    const cancelled = book({ bookedAt: ago(3 * day).toISOString(), cancelledAt });
    const booked = Array.from({ length: 21 }, () => book().inviteeId);
    const { meetings, pages } = await listMeetings();
    expect(pages).toBe(2);
    expect(meetings).toHaveLength(22);
    expect(meetings.map(({ inviteeId }) => inviteeId)).not.toContain(old.inviteeId);
    expect(meetings.map(({ inviteeId }) => inviteeId)).toEqual(expect.arrayContaining(booked));
    expect(meetings).toContainEqual({
      inviteeId: cancelled.inviteeId,
      change: 'cancelled',
      movedFrom: null,
      email: 'noor@haddad.example',
      personName: 'Noor Haddad',
      meetingType: 'Intro call',
      startsAt: new Date(cancelled.startsAt),
      happenedAt: new Date(cancelledAt),
    });
  });

  test('reads one that was booked and cancelled as both, and a moved one as a booking', async () => {
    const { book } = session.fake.calendly;
    const both = book({ cancelledAt: ago(0).toISOString() });
    const earlier = book({ cancelledAt: ago(0).toISOString(), isMoved: true });
    const later = book({ movedFrom: earlier.inviteeId });
    const { meetings } = await listMeetings();
    expect(meetings.map(({ inviteeId, change }) => `${inviteeId} ${change}`).toSorted()).toEqual(
      [
        `${both.inviteeId} booked`,
        `${both.inviteeId} cancelled`,
        `${earlier.inviteeId} booked`,
        `${later.inviteeId} booked`,
      ].toSorted(),
    );
    expect(meetings.find(({ inviteeId }) => inviteeId === later.inviteeId)?.movedFrom).toBe(
      earlier.inviteeId,
    );
  });

  test('reads a new guest of an old meeting for many people', async () => {
    const { book } = session.fake.calendly;
    const shared = { eventId: 'webinar', places: 50, bookedAt: ago(5 * day).toISOString() };
    book(shared);
    const late = book({ ...shared, bookedAt: ago(minute).toISOString() });
    const { meetings } = await listMeetings();
    expect(meetings.map(({ inviteeId }) => inviteeId)).toContain(late.inviteeId);
  });

  test('asks for the own meetings alone when the person is no admin', async () => {
    session.fake.calendly.rules.isAdmin = false;
    const { inviteeId } = session.fake.calendly.book();
    await expect(listMeetings(ago(day), 'user')).resolves.toMatchObject({
      meetings: [{ inviteeId }],
    });
    await expect(listMeetings()).rejects.toMatchObject({ kind: 'no_permission' });
  });
});
