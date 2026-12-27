import {
  deleteWorkspace,
  findWorkspaceState,
  listPurgeableWorkspaces,
  purgeWorkspaceRecord,
  purgeWorkspaceSheets,
  startWorkspacePurge,
} from '@swift-wing/database';
import type { Database } from '@swift-wing/database';

export async function removeWorkspace(
  database: Database,
  { organizationId, at }: { organizationId: string; at: Date },
) {
  const workspace = await findWorkspaceState(database, organizationId);
  if (workspace === undefined) {
    return;
  }
  const workspaceId = workspace.id;
  await deleteWorkspace(database, { workspaceId, at: new Date(0) });
  const deletedBefore = new Date(1);
  await startWorkspacePurge(database, { workspaceId, deletedBefore, at });
  await purgeWorkspaceSheets(database, workspaceId);
  for (const deleted of await listPurgeableWorkspaces(database, { deletedBefore })) {
    await purgeWorkspaceRecord(database, deleted);
  }
}
