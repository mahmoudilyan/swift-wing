import { expect, test } from 'vitest';
import { readCalendlyMessage } from './read-meetings.ts';

const eventUri = 'https://api.calendly.com/scheduled_events/EVENT';
const inviteeUri = `${eventUri}/invitees/INVITEE`;

const payload = {
  uri: inviteeUri,
  email: ' Noor@Haddad.example ',
  name: 'Noor Haddad',
  status: 'active',
  created_at: '2026-12-29T08:59:58.123456Z',
  rescheduled: false,
  old_invitee: null,
  new_invitee: null,
  questions_and_answers: [{ question: 'Budget?', answer: 'A secret answer', position: 0 }],
  text_reminder_number: '+1 202 555 0114',
  scheduled_event: {
    uri: eventUri,
    name: 'Intro call',
    start_time: '2027-01-04T09:00:00.000000Z',
    location: { type: 'physical', location: 'A secret place' },
  },
};

function read(event: string, change: Record<string, unknown> = {}) {
  return readCalendlyMessage(
    JSON.stringify({
      event,
      created_at: '2026-12-29T09:00:00.000000Z',
      created_by: 'https://api.calendly.com/users/7301',
      payload: { ...payload, ...change },
    }),
  );
}

const meeting = {
  inviteeId: 'INVITEE',
  change: 'booked',
  movedFrom: null,
  email: 'noor@haddad.example',
  personName: 'Noor Haddad',
  meetingType: 'Intro call',
  startsAt: new Date('2027-01-04T09:00:00Z'),
  happenedAt: new Date('2026-12-29T08:59:58.123Z'),
};

test('keeps only who booked, what and when', () => {
  expect(read('invitee.created')).toEqual({ status: 'meeting', meeting });
});

test('reads a cancellation with its own time', () => {
  const cancellation = {
    canceled_by: 'Noor Haddad',
    reason: 'A secret reason',
    canceler_type: 'invitee',
    created_at: '2026-12-29T08:30:00.000000Z',
  };
  expect(read('invitee.canceled', { status: 'canceled', cancellation })).toEqual({
    status: 'meeting',
    meeting: { ...meeting, change: 'cancelled', happenedAt: new Date('2026-12-29T08:30:00Z') },
  });
  expect(read('invitee.canceled', { status: 'canceled' })).toMatchObject({
    meeting: { change: 'cancelled', happenedAt: new Date('2026-12-29T09:00:00Z') },
  });
});

test('a moved meeting is no cancellation, and its booking names the earlier one', () => {
  const moved = { rescheduled: true, new_invitee: `${eventUri}/invitees/LATER` };
  expect(read('invitee.canceled', moved)).toEqual({ status: 'ignored' });
  expect(read('invitee.created', { old_invitee: `${eventUri}/invitees/EARLIER` })).toMatchObject({
    meeting: { change: 'booked', movedFrom: 'EARLIER' },
  });
});

test('shortens long texts, and lives without a name or a meeting type', () => {
  expect(read('invitee.created', { name: 'n'.repeat(500) })).toMatchObject({
    meeting: { personName: 'n'.repeat(200) },
  });
  const scheduled_event = { ...payload.scheduled_event, name: null };
  expect(read('invitee.created', { name: ' ', scheduled_event })).toMatchObject({
    meeting: { personName: null, meetingType: '' },
  });
});

test('leaves out a person without an email, and events that nobody asked for', () => {
  expect(read('invitee.created', { email: 'nobody' })).toEqual({ status: 'ignored' });
  expect(read('invitee_no_show.created')).toEqual({ status: 'ignored' });
  expect(read('routing_form_submission.created')).toEqual({ status: 'ignored' });
});

test.each(['', 'no json', '[]', '{}', '{"event":"invitee.created"}'])('cannot read %j', (text) => {
  expect(readCalendlyMessage(text)).toEqual({ status: 'unreadable' });
});
