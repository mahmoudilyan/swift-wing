import { and, eq, exists, inArray } from 'drizzle-orm';
import type { Database } from '../create-database.ts';
import { runs, sheets, workspaces } from '../schema/index.ts';
import { findCredits, lockCredits } from './credits.ts';
import { usageMonth } from './usage.ts';

type NewWorkspace = {
  clerkOrganizationId: string;
  monthlyAllowanceMicros: number | null;
  findName?: () => Promise<string>;
};

export async function findWorkspaceState(
  database: Pick<Database, 'select'>,
  clerkOrganizationId: string,
) {
  const [workspace] = await database
    .select({ id: workspaces.id, deletedAt: workspaces.deletedAt })
    .from(workspaces)
    .where(eq(workspaces.clerkOrganizationId, clerkOrganizationId));
  return workspace;
}

export async function findWorkspaceName(
  database: Pick<Database, 'select'>,
  workspaceId: string,
): Promise<string> {
  const [workspace] = await database
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  if (workspace === undefined) {
    throw new Error('The workspace does not exist');
  }
  return workspace.name;
}

async function findWorkspaceId(database: Database, clerkOrganizationId: string) {
  return (await findWorkspaceState(database, clerkOrganizationId))?.id;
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

type AllowanceChange = {
  micros: number | null;
  at: Date;
} & ({ workspaceId: string } | { currentMicros: number });

export async function setMonthlyAllowance(
  database: Database,
  { micros, at, ...chosen }: AllowanceChange,
): Promise<string[]> {
  const month = usageMonth(at);
  return database.transaction(async (transaction) => {
    const changed = await transaction
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(
        'workspaceId' in chosen
          ? eq(workspaces.id, chosen.workspaceId)
          : eq(workspaces.monthlyAllowanceMicros, chosen.currentMicros),
      )
      .orderBy(workspaces.id)
      .for('no key update');
    for (const { id: workspaceId } of changed) {
      await lockCredits(transaction, { workspaceId, month });
      await transaction
        .update(workspaces)
        .set({ monthlyAllowanceMicros: micros })
        .where(eq(workspaces.id, workspaceId));
      await lockCredits(transaction, { workspaceId, month });
    }
    return changed.map(({ id }) => id);
  });
}
