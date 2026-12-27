import { and, asc, eq, notInArray } from 'drizzle-orm';
import type { Database, Transaction } from '../create-database.ts';
import { runs, sheets } from '../schema/index.ts';
import { changeRunStatus, finishedStatuses } from './run-status.ts';

export function endSheetRuns(
  database: Database | Transaction,
  { workspaceId, sheetId }: { workspaceId: string; sheetId: string },
): Promise<string[]> {
  return database.transaction(async (transaction) => {
    const unfinished = await transaction
      .select({ id: runs.id, status: runs.status, revision: runs.revision })
      .from(runs)
      .innerJoin(sheets, eq(sheets.id, runs.sheetId))
      .where(
        and(
          eq(runs.sheetId, sheetId),
          eq(sheets.workspaceId, workspaceId),
          notInArray(runs.status, [...finishedStatuses, 'ending']),
        ),
      )
      .orderBy(asc(runs.id))
      .for('update', { of: runs });
    const endedRunIds: string[] = [];
    for (const { id: runId, status: from, revision } of unfinished) {
      const change = { workspaceId, runId, revision, from, to: 'ending' as const };
      if (await changeRunStatus(transaction, change)) {
        endedRunIds.push(runId);
      }
    }
    return endedRunIds;
  });
}
