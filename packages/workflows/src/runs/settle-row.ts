import { addRunLeadToDoNotContact, findRowAttempts, saveCellResult } from '@swift-wing/database';
import type { CellResult, Database } from '@swift-wing/database';
import { decideRowStatus } from '@swift-wing/enrichment';
import type { RowInput } from './run-steps.ts';

type RowAttempts = NonNullable<Awaited<ReturnType<typeof findRowAttempts>>>;

function decideResult({ attempts, isDeleted }: RowAttempts, isBroken: boolean): CellResult {
  if (isDeleted) {
    return { status: 'skipped' };
  }
  const accepted = attempts.find(({ outcome }) => outcome === 'accepted');
  if (typeof accepted?.value === 'string' && accepted.endpointId !== null) {
    return { status: 'found', value: accepted.value, endpointId: accepted.endpointId };
  }
  const status = decideRowStatus(attempts);
  return { status: isBroken || status === 'found' ? 'error' : status };
}

export async function settleRow(
  database: Database,
  { isBroken, ...row }: RowInput & { isBroken: boolean },
): Promise<void> {
  const { rowId, runId, workspaceId } = row;
  const found = await findRowAttempts(database, row);
  if (found?.attempts.some(({ outcome }) => outcome === 'opted_out') === true) {
    await addRunLeadToDoNotContact(database, { workspaceId, runId, rowId });
  }
  if (found !== undefined) {
    await saveCellResult(database, {
      workspaceId,
      runId,
      rowId,
      result: decideResult(found, isBroken),
    });
  }
}
