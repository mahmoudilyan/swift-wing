import { randomUUID } from 'node:crypto';
import type { Database } from '../src/create-database.ts';
import { replaceSubscription, storeMeetings } from '../src/index.ts';
import type { NewMeeting } from '../src/index.ts';
import { connections } from '../src/schema/index.ts';
import { newConnection } from './audience-fixture.ts';
import { inMinutes, start } from './signal-world.ts';
import { takeFirst } from './take-first.ts';

export async function connectCalendly(database: Database, workspaceId: string) {
  return takeFirst(
    await database
      .insert(connections)
      .values({ ...newConnection(workspaceId), platform: 'calendly', externalAccountId: 'ada' })
      .returning({ id: connections.id }),
  ).id;
}

export async function subscribe(
  database: Database,
  {
    workspaceId,
    connectionId,
    replacesId = null,
    at = start,
  }: {
    workspaceId: string;
    connectionId: string;
    replacesId?: string | null;
    at?: Date;
  },
) {
  const subscriptionId = await replaceSubscription(database, {
    ...{ workspaceId, connectionId, replacesId, at },
    seal: (id) => `sealed for ${id}`,
  });
  if (subscriptionId === undefined) {
    throw new Error('The subscription was refused');
  }
  return subscriptionId;
}

export function newMeeting(change: Partial<NewMeeting> = {}): NewMeeting {
  return {
    ...{ inviteeId: randomUUID(), change: 'booked', movedFrom: null },
    ...{ email: 'noor@haddad.example', personName: 'Noor Haddad' },
    ...{ meetingType: 'Intro call', startsAt: inMinutes(1440), happenedAt: start },
    ...change,
  };
}

export async function openCalendly(database: Database, workspaceId: string) {
  const connectionId = await connectCalendly(database, workspaceId);
  const subscriptionId = await subscribe(database, { workspaceId, connectionId });
  return {
    connectionId,
    subscriptionId,
    hear: (...changes: Partial<NewMeeting>[]) =>
      storeMeetings(database, {
        subscriptionId,
        meetings: changes.map(newMeeting),
        at: start,
      }),
  };
}
