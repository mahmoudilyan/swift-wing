import { and, eq } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { workspaceUsage, workspaces } from '../schema/index.ts';

export function usageMonth(at: Date) {
  return `${at.toISOString().slice(0, 7)}-01`;
}

export async function lockUsage(
  transaction: Transaction,
  { workspaceId, month }: { workspaceId: string; month: string },
) {
  await transaction.insert(workspaceUsage).values({ workspaceId, month }).onConflictDoNothing();
  await transaction
    .select({ month: workspaceUsage.month })
    .from(workspaceUsage)
    .where(and(eq(workspaceUsage.workspaceId, workspaceId), eq(workspaceUsage.month, month)))
    .for('update');
}

export async function findUsage(
  database: Pick<Database, 'select'>,
  { workspaceId, at }: { workspaceId: string; at: Date },
) {
  const [usage] = await database
    .select({
      reservedMicros: workspaceUsage.reservedMicros,
      spentMicros: workspaceUsage.spentMicros,
      allowanceMicros: workspaces.monthlyAllowanceMicros,
    })
    .from(workspaces)
    .leftJoin(
      workspaceUsage,
      and(eq(workspaceUsage.workspaceId, workspaces.id), eq(workspaceUsage.month, usageMonth(at))),
    )
    .where(eq(workspaces.id, workspaceId));
  if (usage === undefined) {
    return undefined;
  }
  return {
    reservedMicros: usage.reservedMicros ?? 0,
    spentMicros: usage.spentMicros ?? 0,
    allowanceMicros: usage.allowanceMicros,
  };
}
