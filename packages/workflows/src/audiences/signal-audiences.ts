import type { SignalWithStart } from '../client/create-signaler.ts';
import type { TaskQueue } from '../task-queues.ts';

const taskQueue = 'audiences' satisfies TaskQueue;
const atOnce = 10;

type Workflow = 'audienceSync' | 'audienceResult' | 'audienceRemove' | 'connectionClose';

const workflowIds: Record<Workflow, string> = {
  audienceSync: 'audience-sync',
  audienceResult: 'audience-result',
  audienceRemove: 'audience-remove',
  connectionClose: 'connection-close',
};

async function signalAll(
  signalWithStart: SignalWithStart,
  workflow: Workflow,
  ids: readonly string[],
  isUrgent = false,
) {
  for (let start = 0; start < ids.length; start += atOnce) {
    const answers = await Promise.all(
      ids.slice(start, start + atOnce).map((id) =>
        signalWithStart(workflow, {
          workflowId: `${workflowIds[workflow]}-${id}`,
          taskQueue,
          args: [id],
          signal: 'requested',
          signalArgs: [isUrgent],
        }),
      ),
    );
    if (!answers.includes(true)) {
      return;
    }
  }
}

export function signalAudienceSyncs(
  signalWithStart: SignalWithStart,
  targetIds: readonly string[],
  { isUrgent = true }: { isUrgent?: boolean } = {},
): Promise<void> {
  return signalAll(signalWithStart, 'audienceSync', targetIds, isUrgent);
}

export function signalAudienceResults(
  signalWithStart: SignalWithStart,
  targetIds: readonly string[],
): Promise<void> {
  return signalAll(signalWithStart, 'audienceResult', targetIds);
}

export function signalAudienceRemovals(
  signalWithStart: SignalWithStart,
  targetIds: readonly string[],
): Promise<void> {
  return signalAll(signalWithStart, 'audienceRemove', targetIds);
}

export function signalConnectionCloses(
  signalWithStart: SignalWithStart,
  connectionIds: readonly string[],
): Promise<void> {
  return signalAll(signalWithStart, 'connectionClose', connectionIds);
}
