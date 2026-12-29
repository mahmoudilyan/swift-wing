import { readEmail } from '@swift-wing/shared';
import { z } from 'zod';
import type { CalendlyMeeting } from './calendly-account.ts';

const longestText = 200;
const moment = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const inviteeSchema = z.object({
  uri: z.string().min(1),
  email: z.string(),
  name: z.string().nullish(),
  status: z.string(),
  created_at: moment,
  rescheduled: z.boolean().nullish(),
  old_invitee: z.string().nullish(),
  cancellation: z.object({ created_at: moment }).nullish(),
});
type Invitee = z.output<typeof inviteeSchema>;

export const scheduledEventSchema = z.object({
  uri: z.string().min(1),
  name: z.string().nullish(),
  start_time: moment,
});
type ScheduledEvent = z.output<typeof scheduledEventSchema>;

const otherMessageSchema = z.object({ event: z.string() });
const inviteeEvents = ['invitee.created', 'invitee.canceled'] as const;
const messageSchema = z.object({
  event: z.enum(inviteeEvents),
  created_at: moment,
  payload: inviteeSchema.extend({ scheduled_event: scheduledEventSchema }),
});

type InviteeMessage = z.output<typeof messageSchema>;

export type CalendlyMessage =
  { status: 'unreadable' | 'ignored' } | { status: 'meeting'; meeting: CalendlyMeeting };

export function readCalendlyId(uri: string) {
  return uri.split('/').at(-1) ?? uri;
}

function readText(value: string | null | undefined) {
  return (value ?? '').replaceAll('\0', '').trim().slice(0, longestText);
}

function toMeeting(
  invitee: Invitee,
  event: ScheduledEvent,
  happened: Pick<CalendlyMeeting, 'change' | 'happenedAt'>,
): CalendlyMeeting | undefined {
  const email = readEmail(invitee.email);
  if (email === undefined) return undefined;
  const isMoved = happened.change === 'booked' && Boolean(invitee.old_invitee);
  return {
    ...happened,
    inviteeId: readCalendlyId(invitee.uri),
    movedFrom: isMoved ? readCalendlyId(invitee.old_invitee ?? '') : null,
    email,
    personName: readText(invitee.name) || null,
    meetingType: readText(event.name),
    startsAt: event.start_time,
  };
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function readOtherMessage(body: unknown): CalendlyMessage {
  const { data } = otherMessageSchema.safeParse(body);
  const isKnown = inviteeEvents.some((name) => name === data?.event);
  return { status: data === undefined || isKnown ? 'unreadable' : 'ignored' };
}

function readChange({ created_at: sentAt, event, payload }: InviteeMessage) {
  return event === 'invitee.created'
    ? { change: 'booked' as const, happenedAt: payload.created_at }
    : { change: 'cancelled' as const, happenedAt: payload.cancellation?.created_at ?? sentAt };
}

export function readCalendlyMessage(text: string): CalendlyMessage {
  const body = readJson(text);
  const { data } = messageSchema.safeParse(body);
  if (!data) return readOtherMessage(body);
  const { payload } = data;
  const happened = readChange(data);
  if (happened.change === 'cancelled' && payload.rescheduled) return { status: 'ignored' };
  const meeting = toMeeting(payload, payload.scheduled_event, happened);
  return meeting === undefined ? { status: 'ignored' } : { status: 'meeting', meeting };
}

export function listChanges(
  invitee: Invitee,
  event: ScheduledEvent,
  since: Date,
): CalendlyMeeting[] {
  const cancelledAt = invitee.rescheduled ? undefined : invitee.cancellation?.created_at;
  const booked = { change: 'booked' as const, happenedAt: invitee.created_at };
  const cancelled =
    cancelledAt === undefined ? [] : [{ change: 'cancelled' as const, happenedAt: cancelledAt }];
  return [booked, ...cancelled]
    .filter(({ happenedAt }) => happenedAt >= since)
    .flatMap((happened) => toMeeting(invitee, event, happened) ?? []);
}
