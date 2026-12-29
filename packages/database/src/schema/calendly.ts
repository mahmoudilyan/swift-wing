import { sql } from 'drizzle-orm';
import { check, foreignKey, index, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, instant, now } from './columns.ts';
import { connections } from './connection.ts';

export const calendlyReads = pgEnum('calendly_reads', ['organization', 'user']);
export const meetingChange = pgEnum('meeting_change', ['booked', 'cancelled']);

export const calendlySubscriptions = pgTable(
  'calendly_subscriptions',
  {
    id: id(),
    workspaceId: uuid().notNull(),
    connectionId: uuid().notNull().unique(),
    signingKey: text().notNull(),
    externalId: text(),
    reads: calendlyReads(),
    heardUntil: instant().notNull(),
    missedSince: instant(),
    missedPage: text(),
    refusedAt: instant(),
    nextCheckAt: instant().notNull(),
    createdAt: now(),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.connectionId],
      foreignColumns: [connections.workspaceId, connections.id],
    }).onDelete('cascade'),
    index().on(t.workspaceId, t.connectionId),
    index().on(t.nextCheckAt),
    check('calendly_subscriptions_made', sql`(${t.externalId} is null) = (${t.reads} is null)`),
  ],
);

export const calendlyMessages = pgTable(
  'calendly_messages',
  {
    id: id(),
    workspaceId: uuid().notNull(),
    connectionId: uuid().notNull(),
    inviteeId: text().notNull(),
    change: meetingChange().notNull(),
    movedFrom: text(),
    email: text(),
    personName: text(),
    meetingType: text(),
    startsAt: instant(),
    happenedAt: instant().notNull(),
    createdAt: now(),
    handledAt: instant(),
  },
  (t) => [
    unique().on(t.connectionId, t.inviteeId, t.change),
    foreignKey({
      columns: [t.workspaceId, t.connectionId],
      foreignColumns: [connections.workspaceId, connections.id],
    }).onDelete('cascade'),
    index().on(t.workspaceId, t.connectionId),
    index('calendly_messages_waiting')
      .on(t.happenedAt)
      .where(sql`${t.handledAt} is null`),
    index().on(t.handledAt),
    index('calendly_messages_moved')
      .on(t.connectionId, t.movedFrom)
      .where(sql`${t.movedFrom} is not null`),
    check(
      'calendly_messages_wiped',
      sql`case when ${t.handledAt} is null
        then num_nulls(${t.email}, ${t.meetingType}, ${t.startsAt}) = 0
        else num_nonnulls(${t.email}, ${t.personName}, ${t.meetingType}) = 0
          and (${t.startsAt} is null or ${t.movedFrom} is not null)
      end`,
    ),
  ],
);
