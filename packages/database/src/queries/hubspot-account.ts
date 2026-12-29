import { findHubspotObstacle, hubspotCompaniesScope } from '@swift-wing/shared';
import type { HubspotObstacle, Platform } from '@swift-wing/shared';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { connections } from '../schema/index.ts';
import { isLiveConnection } from './live-connection.ts';

type Reader = Pick<Database, 'select'>;

export type HubspotReader =
  | { obstacle: null; connectionId: string }
  | { obstacle: HubspotObstacle; signedOutAt: Date | null };

export function mayReadCompanies(scopes: readonly string[]) {
  return scopes.includes(hubspotCompaniesScope);
}

export async function findHubspotReader(
  database: Reader,
  { workspaceId, platformsSetUp }: { workspaceId: string; platformsSetUp?: readonly Platform[] },
): Promise<HubspotReader> {
  if (platformsSetUp?.includes('hubspot') === false) {
    return { obstacle: 'not_set_up', signedOutAt: null };
  }
  const [found] = await database
    .select({
      connectionId: connections.id,
      status: connections.status,
      scopes: connections.scopes,
      signedOutAt: connections.signedOutAt,
    })
    .from(connections)
    .where(
      and(
        eq(connections.workspaceId, workspaceId),
        eq(connections.platform, 'hubspot'),
        isLiveConnection,
      ),
    );
  if (found === undefined) {
    return { obstacle: 'not_connected', signedOutAt: null };
  }
  const obstacle = findHubspotObstacle({
    state: found.status === 'connected' ? 'connected' : 'signed_out',
    readsCompanies: mayReadCompanies(found.scopes),
  });
  return obstacle === null
    ? { obstacle, connectionId: found.connectionId }
    : { obstacle, signedOutAt: found.signedOutAt };
}
