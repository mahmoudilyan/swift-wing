import { randomUUID } from 'node:crypto';
import { hubspotCompaniesScope } from '@swift-wing/shared';
import type { Database } from '../src/create-database.ts';
import { connections } from '../src/schema/index.ts';
import { newConnection } from './audience-fixture.ts';
import { takeFirst } from './take-first.ts';

export async function connectHubspot(
  database: Database,
  workspaceId: string,
  scopes: string[] = ['oauth', hubspotCompaniesScope],
) {
  return takeFirst(
    await database
      .insert(connections)
      .values({
        ...{ ...newConnection(workspaceId), scopes, platform: 'hubspot' },
        externalAccountId: randomUUID(),
      })
      .returning({ id: connections.id }),
  ).id;
}
