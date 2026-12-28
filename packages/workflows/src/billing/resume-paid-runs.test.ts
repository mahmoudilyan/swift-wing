import { beginRun, changeRunStatus, setMonthlyAllowance } from '@swift-wing/database';
import { expect, test, vi } from 'vitest';
import { openRunFixture } from '../../tests/run-fixture.ts';
import { createResumePaidRuns } from '../client/resume-paid-runs.ts';

const { createList, database, readRun } = await openRunFixture();
const at = new Date();

test('wakes the paused runs of a workspace when its credits are enough again', async () => {
  const list = await createList({ leads: [['Ada Lovelace', 'Engines']] });
  const run = await list.startRun();
  const { workspaceId } = run;
  await setMonthlyAllowance(database, { workspaceId, micros: 0, at });
  await beginRun(database, run);
  const { revision } = (await readRun(run)).run;
  await changeRunStatus(database, {
    ...run,
    revision,
    from: 'running',
    to: 'paused',
    pauseReason: 'workspace_allowance',
  });
  const signalWithStart = vi.fn().mockResolvedValue(true);
  const resume = createResumePaidRuns({ database, now: () => at, signalWithStart });

  await resume(workspaceId);
  expect(signalWithStart).not.toHaveBeenCalled();

  await setMonthlyAllowance(database, { workspaceId, micros: 1_000_000, at });
  await Promise.all([resume(workspaceId), resume(workspaceId)]);

  expect((await readRun(run)).run.status).toBe('starting');
  expect(signalWithStart.mock.calls).toMatchObject([
    ['enrichmentRun', { workflowId: `enrichment-run-${run.runId}`, signal: 'runChanged' }],
  ]);
});
