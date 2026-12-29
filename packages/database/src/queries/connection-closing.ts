import { and, eq } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { connections, trackedSignals } from '../schema/index.ts';
import { forgetMeetings } from './calendly-subscriptions.ts';
import { isLiveConnection } from './live-connection.ts';
import { stopSignals } from './stop-signals.ts';

export async function startClosing(
  database: Database,
  { workspaceId, connectionId, at }: { workspaceId: string; connectionId: string; at: Date },
): Promise<'closing' | 'closed' | 'not_found'> {
  const isOwn = and(eq(connections.id, connectionId), eq(connections.workspaceId, workspaceId));
  await database.transaction(async (transaction) => {
    const [closing] = await transaction
      .update(connections)
      .set({ status: 'closing', closedAt: at, refreshClaimedUntil: null })
      .where(and(isOwn, isLiveConnection))
      .returning({ platform: connections.platform });
    if (closing?.platform === 'calendly') {
      await stopSignals(transaction, { workspaceId, which: eq(trackedSignals.kind, 'meeting') });
    }
  });
  const [found] = await database
    .select({ status: connections.status })
    .from(connections)
    .where(isOwn);
  if (found === undefined) {
    return 'not_found';
  }
  return found.status === 'closed' ? 'closed' : 'closing';
}

export async function wipeConnection(database: Database, connectionId: string): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const { rowCount } = await transaction
      .update(connections)
      .set({ status: 'closed', accessToken: null, refreshToken: null })
      .where(and(eq(connections.id, connectionId), eq(connections.status, 'closing')));
    if (rowCount === 1) {
      await forgetMeetings(transaction, connectionId);
    }
    return rowCount === 1;
  });
}
