import { dayMs } from '@swift-wing/shared';
import { and, asc, eq, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import {
  calendlyMessages,
  calendlySubscriptions,
  connections,
  workspaces,
} from '../schema/index.ts';
import { isLiveConnection } from './live-connection.ts';
import { takeId } from './take-id.ts';

type Reader = Pick<Database, 'select'>;
type Owner = { workspaceId: string; connectionId: string };
type StoredSubscription = typeof calendlySubscriptions.$inferSelect;
export type CalendlySubscription = Omit<StoredSubscription, 'createdAt'>;
export type SubscriptionChange = Partial<
  Omit<CalendlySubscription, 'id' | 'workspaceId' | 'connectionId' | 'signingKey'>
>;
export type DueSubscription = Owner & { subscription: CalendlySubscription | null };

const overlapMs = 60 * 60_000;
const longestMissedMs = 30 * dayMs;

const isConnected = and(
  eq(connections.platform, 'calendly'),
  eq(connections.status, 'connected'),
  isNull(workspaces.deletedAt),
);

function selectConnected(database: Reader) {
  return database
    .select({
      workspaceId: connections.workspaceId,
      connectionId: connections.id,
      subscription: calendlySubscriptions,
    })
    .from(connections)
    .innerJoin(workspaces, eq(workspaces.id, connections.workspaceId))
    .leftJoin(calendlySubscriptions, eq(calendlySubscriptions.connectionId, connections.id))
    .$dynamic();
}

export function listDueSubscriptions(
  database: Reader,
  { at, limit }: { at: Date; limit: number },
): Promise<DueSubscription[]> {
  const isDue = or(isNull(calendlySubscriptions.id), lte(calendlySubscriptions.nextCheckAt, at));
  return selectConnected(database)
    .where(and(isConnected, isDue))
    .orderBy(sql`${calendlySubscriptions.nextCheckAt} asc nulls first`, asc(connections.id))
    .limit(limit);
}

export async function listMissedSubscriptions(database: Reader, { limit }: { limit: number }) {
  const found = await selectConnected(database)
    .where(and(isConnected, isNotNull(calendlySubscriptions.missedSince)))
    .orderBy(asc(calendlySubscriptions.missedSince), asc(connections.id))
    .limit(limit);
  return found.flatMap(({ subscription }) => {
    const missedSince = subscription?.missedSince ?? null;
    return subscription === null || missedSince === null ? [] : [{ ...subscription, missedSince }];
  });
}

export async function findSubscription(database: Reader, subscriptionId: string) {
  const [found] = await database
    .select({
      id: calendlySubscriptions.id,
      workspaceId: calendlySubscriptions.workspaceId,
      signingKey: calendlySubscriptions.signingKey,
    })
    .from(calendlySubscriptions)
    .innerJoin(connections, eq(connections.id, calendlySubscriptions.connectionId))
    .where(and(eq(calendlySubscriptions.id, subscriptionId), isLiveConnection));
  return found;
}

export async function readSubscription(
  database: Reader,
  connectionId: string,
): Promise<CalendlySubscription | undefined> {
  const [found] = await database
    .select()
    .from(calendlySubscriptions)
    .where(eq(calendlySubscriptions.connectionId, connectionId));
  return found;
}

function findMissedSince(replaced: CalendlySubscription | undefined, at: Date) {
  if (replaced === undefined) {
    return null;
  }
  const { externalId, heardUntil, missedSince } = replaced;
  const overlap = externalId === null ? 0 : overlapMs;
  const since = missedSince?.getTime() ?? heardUntil.getTime() - overlap;
  return new Date(Math.max(since, at.getTime() - longestMissedMs));
}

export function replaceSubscription(
  database: Database,
  {
    workspaceId,
    connectionId,
    replacesId,
    at,
    seal,
  }: Owner & { replacesId: string | null; at: Date; seal: (id: string) => string },
): Promise<string | undefined> {
  return database.transaction(async (transaction) => {
    const connected = await transaction
      .select({ id: connections.id })
      .from(connections)
      .where(and(eq(connections.id, connectionId), eq(connections.status, 'connected')))
      .for('no key update');
    const replaced = await readSubscription(transaction, connectionId);
    if (connected.length === 0 || (replaced?.id ?? null) !== replacesId) {
      return undefined;
    }
    await transaction
      .delete(calendlySubscriptions)
      .where(eq(calendlySubscriptions.connectionId, connectionId));
    const id = await takeId(transaction);
    await transaction.insert(calendlySubscriptions).values({
      ...{ id, workspaceId, connectionId, signingKey: seal(id) },
      ...{ heardUntil: replaced?.heardUntil ?? at, nextCheckAt: at },
      missedSince: findMissedSince(replaced, at),
    });
    return id;
  });
}

export async function saveSubscription(
  database: Pick<Database, 'update'>,
  subscriptionId: string,
  change: SubscriptionChange,
): Promise<void> {
  await database
    .update(calendlySubscriptions)
    .set(change)
    .where(eq(calendlySubscriptions.id, subscriptionId));
}

export async function checkSubscriptionAgain(
  transaction: Transaction,
  { connectionId, isOtherAccount }: { connectionId: string; isOtherAccount: boolean },
): Promise<void> {
  if (isOtherAccount) {
    await forgetMeetings(transaction, connectionId);
    return;
  }
  await transaction
    .update(calendlySubscriptions)
    .set({ nextCheckAt: sql`clock_timestamp()` })
    .where(eq(calendlySubscriptions.connectionId, connectionId));
}

export async function forgetMeetings(
  transaction: Transaction,
  connectionId: string,
): Promise<void> {
  await transaction
    .delete(calendlySubscriptions)
    .where(eq(calendlySubscriptions.connectionId, connectionId));
  await transaction.delete(calendlyMessages).where(eq(calendlyMessages.connectionId, connectionId));
}
