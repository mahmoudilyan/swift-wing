import { leadFieldLabels, lookupOutputFields } from '@swift-wing/shared';
import type { WorkflowTestOutcome } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import type { Transaction } from '../create-database.ts';
import { waterfallVersions, workflowRuns } from '../schema/index.ts';
import type { workflowTests } from '../schema/index.ts';
import { resolveInputs } from './automation-lookups.ts';
import type { FindStep } from './automation-lookups.ts';
import { readDataSource } from './data-source.ts';
import {
  completeInputs,
  findLeadLimit,
  insertVersion,
  listReaders,
  lockSheet,
} from './enrichment-columns.ts';
import { listLiveColumns } from './lead-filters.ts';
import { startRun } from './start-run.ts';

type Test = typeof workflowTests.$inferSelect;

async function saveVersion(
  transaction: Transaction,
  { workspaceId, sheetId }: Test,
  step: FindStep,
) {
  const { output } = step;
  await lockSheet(transaction, { workspaceId, sheetId });
  const columns = await listLiveColumns(transaction, sheetId);
  const { inputs } = resolveInputs(step, columns);
  if (inputs.length < (output === 'company_domain' ? 1 : 2)) {
    return undefined;
  }
  const own = columns.find(({ field }) => field === lookupOutputFields[output]);
  const readers = await listReaders(transaction, sheetId);
  return insertVersion(
    transaction,
    {
      sheetId,
      columnId: null,
      number: null,
      output,
      rowLimitMicros: await findLeadLimit(transaction, workspaceId),
    },
    completeInputs(inputs, { columnId: own?.id ?? '', columns, output, readers }),
  );
}

export async function startTestLookup(
  transaction: Transaction,
  { test, step }: { test: Test; step: FindStep },
): Promise<{ runId: string } | WorkflowTestOutcome | undefined> {
  const source = await readDataSource(transaction);
  if (source === null || source.mode === 'off') {
    return 'lookup_failed';
  }
  const versionId = await saveVersion(transaction, test, step);
  if (versionId === undefined) {
    return 'no_input_column';
  }
  const started = await startRun(transaction, {
    workspaceId: test.workspaceId,
    versionId,
    columnName: leadFieldLabels[lookupOutputFields[step.output]],
    kind: 'test',
    rowIds: [test.rowId],
    spendingLimitMicros: null,
  });
  if (started.status !== 'started') {
    await transaction.delete(waterfallVersions).where(eq(waterfallVersions.id, versionId));
    return started.status === 'input_in_use' ? undefined : 'lookup_failed';
  }
  const { runId } = started;
  const { id: testId, workflowId } = test;
  await transaction.insert(workflowRuns).values({ runId, workflowId, stepId: step.id, testId });
  return { runId };
}
