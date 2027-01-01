import {
  addRunLeadToDoNotContact,
  doNotContactReason,
  findRowAttempts,
  holdBackRow,
  saveCellResult,
} from '@swift-wing/database';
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
  const reference = { workspaceId, runId, rowId };
  const found = await findRowAttempts(database, row);
  if (found === undefined) {
    return;
  }
  const optedOut = found.attempts.find(({ outcome }) => outcome === 'opted_out');
  const isOptedOut = optedOut !== undefined;
  if (isOptedOut && optedOut.reason !== doNotContactReason) {
    await addRunLeadToDoNotContact(database, reference);
  }
  const result = decideResult(found, isBroken);
  const isFinal = isBroken || isOptedOut || found.isDeleted || result.status === 'found';
  if (isFinal || !(await holdBackRow(database, reference))) {
    await saveCellResult(database, { ...reference, result });
  }
}
