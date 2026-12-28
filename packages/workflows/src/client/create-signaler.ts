import type {
  Client,
  Workflow,
  WithWorkflowArgs,
  WorkflowSignalWithStartOptions,
} from '@temporalio/client';
import { describeFailure } from './log.ts';
import type { Log } from './log.ts';

export type SignalWithStart = <WorkflowFn extends Workflow, SignalArgs extends unknown[] = []>(
  workflow: string | WorkflowFn,
  options: WithWorkflowArgs<WorkflowFn, WorkflowSignalWithStartOptions<SignalArgs>>,
) => Promise<boolean>;

const limitMs = 2000;

export function createSignaler({ client, log }: { client: Client; log: Log }): SignalWithStart {
  return async (workflow, options) => {
    try {
      await client.withDeadline(Date.now() + limitMs, () =>
        client.workflow.signalWithStart(workflow, options),
      );
      return true;
    } catch (error) {
      log('error', 'Temporal did not take a signal', {
        workflowId: options.workflowId,
        reason: describeFailure(error),
      });
      return false;
    }
  };
}
