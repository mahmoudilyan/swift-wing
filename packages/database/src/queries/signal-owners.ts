import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { trackedSignals } from '../schema/index.ts';
import type { WorkflowReference } from './automation-versions.ts';

export async function lockOwningSignal(
  transaction: Transaction,
  { workspaceId, workflowId }: WorkflowReference,
) {
  const [signal] = await transaction
    .select({ id: trackedSignals.id, actions: trackedSignals.actions })
    .from(trackedSignals)
    .where(
      and(eq(trackedSignals.workspaceId, workspaceId), eq(trackedSignals.workflowId, workflowId)),
    )
    .for('no key update');
  return signal;
}

type OwningSignal = Awaited<ReturnType<typeof lockOwningSignal>>;

export async function detachSignal(transaction: Transaction, signal: OwningSignal) {
  if (signal !== undefined) {
    await transaction
      .update(trackedSignals)
      .set({ detachedAt: sql`clock_timestamp()`, updatedAt: sql`clock_timestamp()` })
      .where(and(eq(trackedSignals.id, signal.id), isNull(trackedSignals.detachedAt)));
  }
}

export async function removeSignalWorkflow(transaction: Transaction, signal: OwningSignal) {
  if (signal !== undefined) {
    await transaction
      .update(trackedSignals)
      .set({
        workflowId: null,
        detachedAt: null,
        actions: signal.actions.filter(({ type }) => type === 'start_workflow'),
        updatedAt: sql`clock_timestamp()`,
      })
      .where(eq(trackedSignals.id, signal.id));
  }
}
