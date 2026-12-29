import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { signalHits, workflowBatches, workflowEnrollments } from '../schema/index.ts';
import { endOwnRuns } from './automations.ts';
import { isOneOf } from './id-lists.ts';

type WrongRequest = { workspaceId: string; userId: string; hitId: string; at: Date };
export type WrongHit = { enrollmentIds: string[]; runIds: string[] };

async function cancelEnrollments(transaction: Transaction, eventId: string, at: Date) {
  const batches = transaction
    .select({ id: workflowBatches.id })
    .from(workflowBatches)
    .where(eq(workflowBatches.eventId, eventId));
  const unfinished = await transaction
    .select({
      id: workflowEnrollments.id,
      status: workflowEnrollments.status,
      workflowId: workflowEnrollments.workflowId,
    })
    .from(workflowEnrollments)
    .where(
      and(
        inArray(workflowEnrollments.batchId, batches),
        inArray(workflowEnrollments.status, ['queued', 'active', 'stopped']),
      ),
    )
    .orderBy(asc(workflowEnrollments.id))
    .for('no key update');
  await transaction
    .update(workflowEnrollments)
    .set({
      status: 'cancelled',
      finishedAt: sql`coalesce(${workflowEnrollments.finishedAt}, ${at.toISOString()}::timestamptz)`,
      wakeAt: null,
    })
    .where(
      isOneOf(
        workflowEnrollments.id,
        unfinished.map(({ id }) => id),
      ),
    );
  return unfinished;
}

export function markHitWrong(
  database: Database | Transaction,
  { workspaceId, userId, hitId, at }: WrongRequest,
): Promise<WrongHit | undefined> {
  return database.transaction(async (transaction) => {
    const [hit] = await transaction
      .select({ eventId: signalHits.eventId, wrongAt: signalHits.wrongAt })
      .from(signalHits)
      .where(and(eq(signalHits.id, hitId), eq(signalHits.workspaceId, workspaceId)))
      .for('no key update');
    if (hit === undefined) {
      return undefined;
    }
    if (hit.wrongAt === null) {
      await transaction
        .update(signalHits)
        .set({ wrongAt: at, wrongBy: userId, waitingSince: null, askAgainAt: null })
        .where(eq(signalHits.id, hitId));
    }
    const cancelled =
      hit.eventId === null ? [] : await cancelEnrollments(transaction, hit.eventId, at);
    const runIds: string[] = [];
    for (const workflowId of [...new Set(cancelled.map((item) => item.workflowId))].sort()) {
      runIds.push(...(await endOwnRuns(transaction, { workspaceId, workflowId })));
    }
    return {
      enrollmentIds: cancelled.flatMap(({ id, status }) => (status === 'active' ? [id] : [])),
      runIds,
    };
  });
}
