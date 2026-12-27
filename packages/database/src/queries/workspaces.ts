import { eq } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { workspaces } from '../schema/index.ts';

type NewWorkspace = {
  clerkOrganizationId: string;
  monthlyAllowanceMicros: number | null;
};

async function findWorkspaceId(database: Database, clerkOrganizationId: string) {
  const [workspace] = await database
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.clerkOrganizationId, clerkOrganizationId));
  return workspace?.id;
}

export async function ensureWorkspace(database: Database, workspace: NewWorkspace) {
  const existingId = await findWorkspaceId(database, workspace.clerkOrganizationId);
  if (existingId !== undefined) {
    return existingId;
  }
  await database
    .insert(workspaces)
    .values({ ...workspace, name: 'Workspace' })
    .onConflictDoNothing({ target: workspaces.clerkOrganizationId });
  const createdId = await findWorkspaceId(database, workspace.clerkOrganizationId);
  if (createdId === undefined) {
    throw new Error('The workspace was not created');
  }
  return createdId;
}
