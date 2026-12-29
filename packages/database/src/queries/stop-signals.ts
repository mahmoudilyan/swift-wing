import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { trackedSignals } from '../schema/index.ts';
import { switchWorkflow } from './automations.ts';

export async function stopSignals(
  transaction: Transaction,
  { workspaceId, which }: { workspaceId: string; which: SQL },
): Promise<void> {
  const stopped = await transaction
    .update(trackedSignals)
    .set({ enabledSince: null, disabledAt: sql`clock_timestamp()` })
    .where(
      and(
        which,
        eq(trackedSignals.workspaceId, workspaceId),
        isNotNull(trackedSignals.enabledSince),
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
