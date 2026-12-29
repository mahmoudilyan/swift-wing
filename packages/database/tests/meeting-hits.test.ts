import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addToDoNotContact,
  indexWorkspaceChanges,
  listTrackedSignals,
  readSignalFeed,
  recordMeetingHits,
} from '../src/index.ts';
import { calendlyMessages, signalHits } from '../src/schema/index.ts';
import { openCalendly } from './calendly-fixture.ts';
import { createLeadList } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { dayMs, inMinutes, openSignalWorld, start } from './signal-world.ts';

const database = await openTestDatabase();
const free = { email: 'noor.haddad@gmail.com', personName: 'Noor Haddad' };

async function openMeetings(leads: readonly TestLead[] = []) {
  const world = await openSignalWorld(database, leads);
  const calendly = await openCalendly(database, world.workspaceId);
  return {
    ...world,
    ...calendly,
    trackMeetings: (
      change: 'booked' | 'cancelled' | 'any' = 'booked',
      rules: Parameters<typeof world.track>[1] = {},
    ) => world.track({ kind: 'meeting', change }, rules),
    record: (at = inMinutes(1)) => recordMeetingHits(database, { at, limit: 100 }),
    listMessages: () =>
      database
        .select()
        .from(calendlyMessages)
        .where(eq(calendlyMessages.connectionId, calendly.connectionId)),
  };
}

test('a booked meeting makes one signal with the lead and the company of a work email', async () => {
  const world = await openMeetings();
  const { signalId, workflowId } = await world.trackMeetings();
  await world.hear({ inviteeId: 'one' });
  await world.hear({ inviteeId: 'one' });

  expect(await world.record()).toMatchObject({ recorded: 1, started: 1, errors: [] });
  expect(await world.record()).toMatchObject({ taken: 0 });
  expect(await world.listHits(signalId)).toMatchObject([
    {
      ...{ companyDomain: 'haddad.example', personName: 'Noor Haddad', source: 'calendly' },
      ...{ personEmail: 'noor@haddad.example', happenedAt: start, creditMicros: 0 },
      facts: {
        ...{ kind: 'meeting', change: 'booked', meetingType: 'Intro call' },
        startsAt: inMinutes(1440).toISOString(),
      },
    },
  ]);
  expect(await world.listLeads()).toMatchObject([
    { name: 'Noor Haddad', company: 'haddad.example', work_email: 'noor@haddad.example' },
  ]);
  expect(await world.countStarted(workflowId)).toBe(1);
});

test('a free mail address makes a signal with the person and without a company', async () => {
  const world = await openMeetings();
  const { signalId, workflowId } = await world.trackMeetings();
  await world.hear(free);
  await world.record();

  expect(await world.listHits(signalId)).toMatchObject([
    { companyDomain: null, companyName: '', personEmail: free.email, holdReason: null },
  ]);
  const [lead] = await world.listLeads();
  expect(lead).toMatchObject({ name: 'Noor Haddad', work_email: free.email });
  expect(lead?.['company'] ?? '').toBe('');
  expect(lead?.['company_domain'] ?? '').toBe('');
  expect(await world.countStarted(workflowId)).toBe(1);
  const { hits } = await readSignalFeed(database, {
    ...{ workspaceId: world.workspaceId, userId: 'user_1', search: 'haddad', filters: [] },
    ...{ limit: 10, offset: 0, at: start },
  });
  expect(hits).toMatchObject([
    { company: null, person: { name: 'Noor Haddad', email: free.email } },
  ]);
});

test('a person without a company who is in the list already is not added again', async () => {
  const world = await openMeetings([{ name: 'Noor', work_email: 'Noor.Haddad@gmail.com' }]);
  const { signalId } = await world.trackMeetings();
  await world.hear(free);
  await world.record();
  expect(await world.listHits(signalId)).toMatchObject([{ rowId: world.rowIds[0] }]);
  expect(await world.listLeads()).toHaveLength(1);
});

test('people without a company rest, count and are held back each for themselves', async () => {
  const world = await openMeetings();
  const { signalId } = await world.trackMeetings('booked', { mostPerDay: 2 });
  await world.hear(
    { ...free, happenedAt: inMinutes(1) },
    { ...free, happenedAt: inMinutes(2) },
    { email: 'sara@gmail.com', happenedAt: inMinutes(3) },
    { email: 'omar@gmail.com', happenedAt: inMinutes(4) },
  );
  await world.record(inMinutes(5));
  const hits = await world.listHits(signalId);
  expect(hits.map(({ holdReason, personEmail }) => [personEmail, holdReason])).toEqual([
    [free.email, null],
    [free.email, 'resting'],
    ['sara@gmail.com', null],
    ['omar@gmail.com', 'daily_limit'],
  ]);
  const { signals } = await listTrackedSignals(database, {
    ...{ workspaceId: world.workspaceId, at: inMinutes(6) },
  });
  expect(signals).toMatchObject([{ thisMonth: 2, heldThisMonth: 2 }]);
});

test('somebody who must not be contacted, or is in a list to leave out, goes nowhere', async () => {
  const world = await openMeetings();
  const { workspaceId } = world;
  const { sheetId } = await createLeadList(database, {
    ...{ workspaceId, name: 'Customers', leads: [{ work_email: 'Sara@gmail.com' }] },
  });
  const { signalId } = await world.trackMeetings('booked', { leaveOutSheetIds: [sheetId] });
  await addToDoNotContact(database, {
    ...{ workspaceId, leadKeys: [{ kind: 'email', key: free.email }] },
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await world.hear({ ...free, happenedAt: inMinutes(1) }, { email: 'sara@gmail.com' });
  await world.record(inMinutes(5));
  const hits = await world.listHits(signalId);
  expect(hits.map(({ holdReason, rowId }) => [holdReason, rowId]).toSorted()).toEqual([
    ['do_not_contact', null],
    ['left_out', null],
  ]);
});

test('a cancelled meeting makes its own signal only where that was chosen', async () => {
  const world = await openMeetings();
  const rules = { restDays: 0 };
  const booked = await world.trackMeetings('booked', rules);
  const cancelled = await world.trackMeetings('cancelled', rules);
  const any = await world.trackMeetings('any', rules);
  await world.hear(
    { inviteeId: 'one', happenedAt: inMinutes(1) },
    { inviteeId: 'one', change: 'cancelled', happenedAt: inMinutes(2) },
  );
  await world.record(inMinutes(5));
  const listChanges = async ({ signalId }: { signalId: string }) =>
    (await world.listHits(signalId)).map(({ facts }) => facts.kind === 'meeting' && facts.change);
  expect(await listChanges(booked)).toEqual(['booked']);
  expect(await listChanges(cancelled)).toEqual(['cancelled']);
  expect(await listChanges(any)).toEqual(['booked', 'cancelled']);
});

test('a moved meeting stays one signal and shows its new start', async () => {
  const world = await openMeetings();
  const { signalId } = await world.trackMeetings('any', { restDays: 0 });
  await world.hear({ inviteeId: 'one', happenedAt: inMinutes(1) });
  await world.record(inMinutes(2));
  await world.hear(
    { ...{ inviteeId: 'two', movedFrom: 'one' }, startsAt: inMinutes(5000) },
    { ...{ inviteeId: 'three', movedFrom: 'two' }, startsAt: inMinutes(9000) },
    { inviteeId: 'four', movedFrom: 'unknown' },
  );
  expect(await world.record(inMinutes(3))).toMatchObject({ taken: 3, recorded: 0 });
  const hits = await world.listHits(signalId);
  expect(hits).toHaveLength(1);
  expect(hits[0]?.facts).toMatchObject({ startsAt: inMinutes(9000).toISOString() });
});

const movesInAnyOrder = [
  ['two', 'one', 'three'],
  ['three', 'two', 'one'],
  ['one', 'three', 'two'],
  ['three', 'one', 'two'],
] as const;

test.each(movesInAnyOrder)(
  'a moved meeting shows its last start, whatever arrives first: %s, %s, %s',
  async (...order) => {
    const world = await openMeetings();
    const { signalId } = await world.trackMeetings('any', { restDays: 0 });
    const messages = {
      one: { inviteeId: 'one', startsAt: inMinutes(1440) },
      two: { inviteeId: 'two', movedFrom: 'one', startsAt: inMinutes(9000) },
      three: { inviteeId: 'three', movedFrom: 'two', startsAt: inMinutes(99_000) },
    };
    for (const name of order) {
      await world.hear(messages[name]);
      await world.record();
    }
    expect(await world.listHits(signalId)).toMatchObject([
      { happenedAt: start, facts: { startsAt: inMinutes(99_000).toISOString() } },
    ]);
    await world.hear({ inviteeId: 'four', movedFrom: 'three', startsAt: inMinutes(2000) });
    await world.record();
    expect(await world.listHits(signalId)).toMatchObject([
      { facts: { startsAt: inMinutes(2000).toISOString() } },
    ]);
  },
);

test('a cancellation starts something although the booking was acted on', async () => {
  const world = await openMeetings();
  const { signalId } = await world.trackMeetings('any');
  await world.hear(
    { inviteeId: 'one', happenedAt: inMinutes(1) },
    { inviteeId: 'one', change: 'cancelled', happenedAt: inMinutes(2) },
    { inviteeId: 'two', happenedAt: inMinutes(3) },
    { inviteeId: 'two', change: 'cancelled', happenedAt: inMinutes(4) },
    { ...free, inviteeId: 'three', happenedAt: inMinutes(5) },
    { ...free, inviteeId: 'three', change: 'cancelled', happenedAt: inMinutes(6) },
  );
  await world.record(inMinutes(7));
  const hits = await world.listHits(signalId);
  expect(hits.map(({ dedupeKey, holdReason }) => [dedupeKey, holdReason])).toEqual([
    ['one booked', null],
    ['one cancelled', null],
    ['two booked', 'resting'],
    ['two cancelled', 'resting'],
    ['three booked', null],
    ['three cancelled', null],
  ]);
});

test('what happened before the signal was made, or in another workspace, is not counted', async () => {
  const world = await openMeetings();
  const stranger = await openMeetings();
  const { signalId } = await world.trackMeetings();
  const other = await stranger.trackMeetings();
  await world.hear({ happenedAt: new Date(start.getTime() - dayMs) }, { inviteeId: 'mine' });
  await world.record();
  expect(await world.listHits(signalId)).toHaveLength(1);
  expect(await stranger.listHits(other.signalId)).toEqual([]);
});

test('keeps nothing about the person once a message is handled', async () => {
  const world = await openMeetings();
  const nobody = { email: null, personName: null, meetingType: null, handledAt: inMinutes(1) };
  await world.hear(
    { ...free, happenedAt: inMinutes(1) },
    { ...free, movedFrom: 'one', startsAt: inMinutes(9000), happenedAt: inMinutes(2) },
  );
  await world.record();
  const messages = await world.listMessages();
  expect(
    messages.toSorted((left, right) => left.happenedAt.getTime() - right.happenedAt.getTime()),
  ).toMatchObject([
    { ...nobody, startsAt: null },
    { ...nobody, startsAt: inMinutes(9000) },
  ]);
});

test('one message that fails holds up no other, and is given up after a day', async () => {
  const world = await openMeetings();
  const { signalId } = await world.trackMeetings();
  await world.hear({ meetingType: 'bad\u0001' }, { email: 'sara@store.example' });
  await database.execute(
    `create or replace function refuse_bad() returns trigger language plpgsql as $$
      begin if new.facts ->> 'meetingType' like 'bad%' then raise 'refused'; end if; return new; end $$`,
  );
  await database.execute(
    'create trigger refuse_bad before insert on signal_hits for each row execute function refuse_bad()',
  );
  const first = await world.record(inMinutes(5));
  expect(first).toMatchObject({ taken: 2, recorded: 1 });
  expect(first.errors).toHaveLength(1);
  expect(await world.listHits(signalId)).toHaveLength(1);
  expect(await world.record(inMinutes(6))).toMatchObject({ taken: 1 });
  await world.record(inMinutes(1500));
  expect(await world.record(inMinutes(1501))).toMatchObject({ taken: 0 });
  await database.execute('drop trigger refuse_bad on signal_hits');
});

test('only a meeting may have no company, and it has a person then', async () => {
  const world = await openMeetings();
  const { signalId } = await world.trackMeetings();
  await world.hear(free);
  await world.record();
  const [hit] = await world.listHits(signalId);
  const change = (values: Partial<typeof signalHits.$inferInsert>) =>
    database
      .update(signalHits)
      .set(values)
      .where(eq(signalHits.id, hit?.id ?? ''));
  for (const values of [{ source: 'form' as const }, { personEmail: null }]) {
    await expect(change(values)).rejects.toMatchObject({
      cause: { constraint: 'signal_hits_company' },
    });
  }
});
