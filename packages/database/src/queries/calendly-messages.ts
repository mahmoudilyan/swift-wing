import type { SignalFacts } from '@swift-wing/shared';
import { and, asc, eq, getTableColumns, inArray, isNull, lt } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  calendlyMessages,
  calendlySubscriptions,
  connections,
  workspaces,
} from '../schema/index.ts';
import { isLiveConnection } from './live-connection.ts';

type MeetingFacts = Extract<SignalFacts, { kind: 'meeting' }>;

export type NewMeeting = {
  inviteeId: string;
  change: MeetingFacts['change'];
  movedFrom: string | null;
  email: string;
  personName: string | null;
  meetingType: string;
  startsAt: Date;
  happenedAt: Date;
};
export type StoredMeeting = NewMeeting & { id: string; workspaceId: string; createdAt: Date };

export function storeMeetings(
  database: Database,
  {
    subscriptionId,
    meetings,
    at,
  }: { subscriptionId: string; meetings: readonly NewMeeting[]; at: Date },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const [owner] = await transaction
      .select({
        workspaceId: calendlySubscriptions.workspaceId,
        connectionId: calendlySubscriptions.connectionId,
      })
      .from(calendlySubscriptions)
      .innerJoin(connections, eq(connections.id, calendlySubscriptions.connectionId))
      .where(and(eq(calendlySubscriptions.id, subscriptionId), isLiveConnection))
      .for('share');
    if (owner !== undefined && meetings.length > 0) {
      await transaction
        .insert(calendlyMessages)
        .values(meetings.map((meeting) => ({ ...owner, ...meeting, createdAt: at })))
        .onConflictDoNothing();
    }
    return owner !== undefined;
  });
}

export async function takeWaitingMeetings(
  transaction: Transaction,
  { limit }: { limit: number },
): Promise<StoredMeeting[]> {
  const found = await transaction
    .select(getTableColumns(calendlyMessages))
    .from(calendlyMessages)
    .innerJoin(workspaces, eq(workspaces.id, calendlyMessages.workspaceId))
    .where(and(isNull(calendlyMessages.handledAt), isNull(workspaces.deletedAt)))
    .orderBy(asc(calendlyMessages.happenedAt), asc(calendlyMessages.id))
    .limit(limit)
    .for('no key update', { of: calendlyMessages, skipLocked: true });
  return found.flatMap(({ email, meetingType, startsAt, ...message }) =>
    email === null || meetingType === null || startsAt === null
      ? []
      : [{ ...message, email, meetingType, startsAt }],
  );
}

export async function wipeHandledMeetings(
  transaction: Transaction,
  { messageIds, at }: { messageIds: readonly string[]; at: Date },
): Promise<void> {
  await transaction
    .update(calendlyMessages)
    .set({ handledAt: at, email: null, personName: null, meetingType: null, startsAt: null })
    .where(inArray(calendlyMessages.id, [...messageIds]));
}

export async function purgeMeetingMessages(
  database: Pick<Database, 'delete'>,
  { handledBefore }: { handledBefore: Date },
): Promise<void> {
  await database.delete(calendlyMessages).where(lt(calendlyMessages.handledAt, handledBefore));
}
