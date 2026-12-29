import { dayMs, findCompanyOfEmail } from '@swift-wing/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { signalHits, trackedSignals } from '../schema/index.ts';
import { findLastPlace, takeWaitingMeetings, wipeHandledMeetings } from './calendly-messages.ts';
import type { StoredMeeting } from './calendly-messages.ts';
import { lockSignalsInOrder, recordHit } from './signal-hits.ts';
import type { RecordedHit } from './signal-hits.ts';

type Signal = Awaited<ReturnType<typeof lockSignalsInOrder>>[number];

export type MeetingHits = {
  taken: number;
  recorded: number;
  started: number;
  errors: unknown[];
};

const giveUpAfterMs = dayMs;

function selectMeetingSignals(transaction: Transaction, meetings: readonly StoredMeeting[]) {
  const workspaceIds = [...new Set(meetings.map(({ workspaceId }) => workspaceId))];
  return transaction
    .select({ id: trackedSignals.id })
    .from(trackedSignals)
    .where(
      and(inArray(trackedSignals.workspaceId, workspaceIds), eq(trackedSignals.kind, 'meeting')),
    );
}

function writeKey(inviteeId: string, change: StoredMeeting['change']) {
  return `${inviteeId} ${change}`;
}

async function moveMeeting(
  transaction: Transaction,
  meeting: StoredMeeting & { movedFrom: string },
) {
  const { movedFrom } = meeting;
  const { inviteeId, startsAt } = await findLastPlace(transaction, meeting);
  const start = JSON.stringify({ startsAt: startsAt.toISOString() });
  await transaction
    .update(signalHits)
    .set({
      dedupeKey: writeKey(inviteeId, 'booked'),
      facts: sql`${signalHits.facts} || ${start}::jsonb`,
    })
    .where(
      and(
        inArray(signalHits.signalId, selectMeetingSignals(transaction, [meeting])),
        eq(signalHits.dedupeKey, writeKey(movedFrom, 'booked')),
      ),
    );
}

function wants({ settings }: Signal, { change }: StoredMeeting) {
  return settings.kind === 'meeting' && (settings.change === 'any' || settings.change === change);
}

async function recordMeeting(
  transaction: Transaction,
  { signals, meeting, at }: { signals: readonly Signal[]; meeting: StoredMeeting; at: Date },
) {
  const { change, email, happenedAt, meetingType, movedFrom, workspaceId } = meeting;
  if (movedFrom !== null) {
    await moveMeeting(transaction, { ...meeting, movedFrom });
    return [];
  }
  const { inviteeId, startsAt } =
    change === 'booked' ? await findLastPlace(transaction, meeting) : meeting;
  const domain = findCompanyOfEmail(email);
  const recorded: RecordedHit[] = [];
  for (const signal of signals.filter((own) => own.workspaceId === workspaceId)) {
    if (wants(signal, meeting)) {
      recorded.push(
        await recordHit(transaction, {
          ...{ workspaceId, signalId: signal.id, happenedAt, at, source: 'calendly' },
          dedupeKey: writeKey(inviteeId, change),
          facts: {
            ...{ kind: 'meeting', change, meetingType },
            startsAt: startsAt.toISOString(),
          },
          company: domain === null ? null : { domain, name: '' },
          person: { name: meeting.personName, email },
        }),
      );
    }
  }
  return recorded.filter((hit) => hit.status === 'recorded');
}

export function recordMeetingHits(
  database: Database,
  { at, limit }: { at: Date; limit: number },
): Promise<MeetingHits> {
  return database.transaction(async (transaction) => {
    const meetings = await takeWaitingMeetings(transaction, { limit });
    const total: MeetingHits = { taken: meetings.length, recorded: 0, started: 0, errors: [] };
    if (meetings.length === 0) {
      return total;
    }
    const signalIds = (await selectMeetingSignals(transaction, meetings)).map(({ id }) => id);
    const signals = await lockSignalsInOrder(transaction, { signalIds, at });
    const messageIds: string[] = [];
    for (const meeting of meetings) {
      try {
        const hits = await transaction.transaction((savepoint) =>
          recordMeeting(savepoint, { signals, meeting, at }),
        );
        messageIds.push(meeting.id);
        total.recorded += hits.length;
        total.started += hits.filter(({ eventId }) => eventId !== null).length;
      } catch (error) {
        total.errors.push(error);
        if (at.getTime() - meeting.createdAt.getTime() > giveUpAfterMs) {
          messageIds.push(meeting.id);
        }
      }
    }
    await wipeHandledMeetings(transaction, { messageIds, at });
    return total;
  });
}
