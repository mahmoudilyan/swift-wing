import {
  listWorkspaceConnections,
  listWorkspaceTargets,
  readConnection,
  startClosing,
  wipeConnection,
} from '@swift-wing/database';
import type { AreaContext } from '../areas/area-activities.ts';
import { createAudienceTools } from '../areas/audiences-activities.ts';
import { ignorePlatformErrors } from './audience-maintenance.ts';
import type { AudienceTools } from './audience-tools.ts';
import { revokeRecord } from './close-connection.ts';
import { createRemoveAudience } from './remove-audience.ts';

async function removeAudiences(tools: AudienceTools, workspaceId: string) {
  const removeAudience = createRemoveAudience(tools);
  for (const targetId of await listWorkspaceTargets(tools.database, workspaceId)) {
    const result = await removeAudience({ targetId, earlierWaits: 0 });
    if (result.status === 'wait') {
      throw new Error('A platform asked to wait before its audiences are deleted');
    }
  }
}

async function closeConnection(
  tools: AudienceTools,
  { workspaceId, connectionId }: { workspaceId: string; connectionId: string },
) {
  const { access, database } = tools;
  await startClosing(database, { workspaceId, connectionId, at: access.now() });
  const connection = await readConnection(database, connectionId);
  if (connection !== undefined) {
    await ignorePlatformErrors(tools, 'A platform did not take back a sign-in', () =>
      revokeRecord(tools, connection),
    );
  }
  await wipeConnection(database, connectionId);
}

export async function cleanAudiences(context: AreaContext, workspaceId: string): Promise<void> {
  const tools = createAudienceTools(context);
  await removeAudiences(tools, workspaceId);
  for (const connectionId of await listWorkspaceConnections(tools.database, workspaceId)) {
    await closeConnection(tools, { workspaceId, connectionId });
  }
}
