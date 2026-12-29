import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { trackedSignals } from '../schema/index.ts';
import { switchWorkflow } from './automations.ts';
import { isOneOf } from './id-lists.ts';

export async function stopSignals(
  transaction: Transaction,
  { workspaceId, which }: { workspaceId: string; which: SQL },
): Promise<void> {
  const running = await transaction
    .select({ id: trackedSignals.id })
    .from(trackedSignals)
    .where(
      and(
        which,
        eq(trackedSignals.workspaceId, workspaceId),
        isNotNull(trackedSignals.enabledSince),
      ),
    )
    .orderBy(asc(trackedSignals.id))
    .for('no key update');
  const stopped = await transaction
    .update(trackedSignals)
    .set({ enabledSince: null, disabledAt: sql`clock_timestamp()` })
    .where(
      isOneOf(
        trackedSignals.id,
        running.map(({ id }) => id),
      ),
    )
    .returning({ workflowId: trackedSignals.workflowId });
  const workflowIds = stopped.flatMap(({ workflowId }) => workflowId ?? []).sort();
  for (const workflowId of workflowIds) {
    await switchWorkflow(transaction, {
      ...{ workspaceId, workflowId, enabled: false },
      findProblems: () => [],
    });
  }
}
