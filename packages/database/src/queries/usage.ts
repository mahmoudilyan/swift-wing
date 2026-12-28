import { and, eq } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { workspaceUsage } from '../schema/index.ts';

export function usageMonth(at: Date) {
  return `${at.toISOString().slice(0, 7)}-01`;
}

export function monthStart(at: Date) {
  return new Date(`${usageMonth(at)}T00:00:00Z`);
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
