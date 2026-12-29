import { sourceUnavailable } from '@swift-wing/enrichment';
import { and, eq, exists, inArray, isNull, lte, not, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { attempts, lookups, runCells, runs, waterfallSteps } from '../schema/index.ts';

const isSkipped = sql`${waterfallSteps.endpointId} = any(${runs.skippedEndpointIds})`;

function hasStep(database: Pick<Database, 'select'>, filter: SQL | undefined) {
  return exists(
    database
      .select({ position: waterfallSteps.position })
      .from(runs)
      .innerJoin(
        waterfallSteps,
        and(eq(waterfallSteps.versionId, runs.versionId), eq(waterfallSteps.enabled, true)),
      )
      .leftJoin(
        attempts,
        and(
          eq(attempts.runId, runCells.runId),
          eq(attempts.rowId, runCells.rowId),
          eq(attempts.pass, runCells.pass),
          eq(attempts.position, waterfallSteps.position),
        ),
      )
      .where(and(eq(runs.id, runCells.runId), filter)),
  );
}

export function isHeldBack(database: Pick<Database, 'select'>) {
  const isUnanswered = isNull(attempts.outcome);
  const isRefused = and(eq(attempts.outcome, 'failed'), eq(attempts.reason, sourceUnavailable));
  return and(
    hasStep(database, and(isSkipped, or(isUnanswered, isRefused))),
    not(hasStep(database, and(not(isSkipped), isUnanswered))),
  );
}

export async function reopenRefusedLookups(transaction: Transaction, runId: string) {
  const isFreeRefusal = and(
    eq(lookups.runId, runId),
    eq(lookups.status, 'failed'),
    eq(lookups.failureReason, sourceUnavailable),
    eq(lookups.costMicros, 0),
    lte(lookups.unansweredSends, 1),
  );
  const refused = transaction.select({ id: lookups.id }).from(lookups).where(isFreeRefusal);
  const unfinished = transaction
    .select({ rowId: runCells.rowId })
    .from(runCells)
    .where(
      and(
        eq(runCells.runId, attempts.runId),
        eq(runCells.rowId, attempts.rowId),
        eq(runCells.pass, attempts.pass),
        inArray(runCells.status, ['queued', 'running']),
      ),
    );
  await transaction
    .update(attempts)
    .set({ outcome: null, reason: null })
    .where(and(eq(attempts.runId, runId), inArray(attempts.lookupId, refused), exists(unfinished)));
  const reopened = transaction
    .select({ lookupId: attempts.lookupId })
    .from(attempts)
    .where(and(eq(attempts.lookupId, lookups.id), isNull(attempts.outcome)));
  await transaction
    .update(lookups)
    .set({
      status: 'waiting',
      sendCount: 0,
      unansweredSends: 0,
      sentAt: null,
      rateLimitedUntil: null,
      costMicros: null,
      costSource: null,
      servedVia: null,
      tregCallId: null,
      failureReason: null,
      finishedAt: null,
    })
    .where(and(isFreeRefusal, exists(reopened)));
}
