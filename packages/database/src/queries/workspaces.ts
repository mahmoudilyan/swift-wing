import { and, eq, exists, inArray } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { runs, sheets, workspaces } from '../schema/index.ts';
import { findCredits } from './credits.ts';
import { usageMonth } from './usage.ts';

type NewWorkspace = {
  clerkOrganizationId: string;
  monthlyAllowanceMicros: number | null;
  findName?: () => Promise<string>;
};

async function findWorkspaceId(database: Database, clerkOrganizationId: string) {
  const [workspace] = await database
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.clerkOrganizationId, clerkOrganizationId));
  return workspace?.id;
}

export async function ensureWorkspace(
  database: Database,
  { clerkOrganizationId, monthlyAllowanceMicros, findName }: NewWorkspace,
) {
  const existingId = await findWorkspaceId(database, clerkOrganizationId);
  if (existingId !== undefined) {
    return existingId;
  }
  const name = findName === undefined ? 'Workspace' : await findName();
  await database
    .insert(workspaces)
    .values({ clerkOrganizationId, monthlyAllowanceMicros, name })
    .onConflictDoNothing({ target: workspaces.clerkOrganizationId });
  const createdId = await findWorkspaceId(database, clerkOrganizationId);
  if (createdId === undefined) {
    throw new Error('The workspace was not created');
  }
  return createdId;
}

export async function findWorkspaceSummary(
  database: Database,
  { workspaceId, at }: { workspaceId: string; at: Date },
) {
  const activeRuns = database
    .select({ id: runs.id })
    .from(runs)
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(
      and(
        eq(sheets.workspaceId, workspaceId),
        inArray(runs.status, ['starting', 'running', 'stopping', 'ending']),
      ),
    );
  const [[workspace], credits] = await Promise.all([
    database
      .select({ name: workspaces.name, hasActiveRun: exists(activeRuns).mapWith(Boolean) })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId)),
    findCredits(database, { workspaceId, month: usageMonth(at) }),
  ]);
  return workspace === undefined || credits === undefined
    ? undefined
    : { ...workspace, ...credits };
}
