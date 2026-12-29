import type { SignalFacts } from '@swift-wing/shared';
import { and, asc, eq, getTableColumns, inArray, isNull, lt, sql } from 'drizzle-orm';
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
export type StoredMeeting = NewMeeting & {
  id: string;
  workspaceId: string;
  connectionId: string;
  createdAt: Date;
};

async function lockOwner(transaction: Transaction, subscriptionId: string) {
  const subscription = eq(calendlySubscriptions.id, subscriptionId);
  const [owner] = await transaction
    .select({ workspaceId: connections.workspaceId, connectionId: connections.id })
    .from(connections)
    .where(
      and(
        inArray(
          connections.id,
          transaction
            .select({ id: calendlySubscriptions.connectionId })
            .from(calendlySubscriptions)
            .where(subscription),
        ),
        isLiveConnection,
      ),
    )
    .for('share');
  const isStillThere = (await transaction.$count(calendlySubscriptions, subscription)) > 0;
  return isStillThere ? owner : undefined;
}

export function storeMeetings(
  database: Database,
  {
    subscriptionId,
    meetings,
    at,
  }: { subscriptionId: string; meetings: readonly NewMeeting[]; at: Date },
): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const owner = await lockOwner(transaction, subscriptionId);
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

async function findMove(transaction: Transaction, connectionId: string, movedFrom: string) {
  const [move] = await transaction
    .select({ inviteeId: calendlyMessages.inviteeId, startsAt: calendlyMessages.startsAt })
    .from(calendlyMessages)
    .where(
      and(
        eq(calendlyMessages.connectionId, connectionId),
        eq(calendlyMessages.movedFrom, movedFrom),
      ),
    );
  return move;
}

export async function findLastPlace(
  transaction: Transaction,
  {
    connectionId,
    inviteeId,
    startsAt,
  }: Pick<StoredMeeting, 'connectionId' | 'inviteeId' | 'startsAt'>,
): Promise<Pick<StoredMeeting, 'inviteeId' | 'startsAt'>> {
  const passed = new Set<string>();
  let last = { inviteeId, startsAt };
  while (!passed.has(last.inviteeId)) {
    passed.add(last.inviteeId);
    const move = await findMove(transaction, connectionId, last.inviteeId);
    last = {
      inviteeId: move?.inviteeId ?? last.inviteeId,
      startsAt: move?.startsAt ?? last.startsAt,
    };
  }
  return last;
}

export async function wipeHandledMeetings(
  transaction: Transaction,
  { messageIds, at }: { messageIds: readonly string[]; at: Date },
): Promise<void> {
  await transaction
    .update(calendlyMessages)
    .set({
      ...{ handledAt: at, email: null, personName: null, meetingType: null },
      startsAt: sql`case when ${calendlyMessages.movedFrom} is not null then ${calendlyMessages.startsAt} end`,
    })
    .where(inArray(calendlyMessages.id, [...messageIds]));
}

export async function purgeMeetingMessages(
  database: Pick<Database, 'delete'>,
  { handledBefore }: { handledBefore: Date },
): Promise<void> {
  await database.delete(calendlyMessages).where(lt(calendlyMessages.handledAt, handledBefore));
}
