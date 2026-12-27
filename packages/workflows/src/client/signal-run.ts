import type { enrichmentRun, runChanged } from '../runs/enrichment-run.ts';
import type { RunInput } from '../runs/run-steps.ts';
import { enrichmentTaskQueue } from '../task-queues.ts';
import type { SignalWithStart } from './create-signaler.ts';

const workflow = 'enrichmentRun' satisfies (typeof enrichmentRun)['name'];
const signal = 'runChanged' satisfies (typeof runChanged)['name'];

export function signalRun(
  signalWithStart: SignalWithStart,
  { runId, workspaceId }: RunInput,
): Promise<boolean> {
  return signalWithStart<typeof enrichmentRun>(workflow, {
    taskQueue: enrichmentTaskQueue,
    workflowId: `enrichment-run-${runId}`,
    args: [{ workspaceId, runId }],
    signal,
    signalArgs: [],
  });
}
