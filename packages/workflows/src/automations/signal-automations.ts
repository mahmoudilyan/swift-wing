import type { SignalWithStart } from '../client/create-signaler.ts';
import type { TaskQueue } from '../task-queues.ts';
import type {
  automationDigest,
  automationDispatcher,
  automationEnrollment,
  automationTest,
  look,
} from './automation-workflows.ts';

const taskQueue = 'automations' satisfies TaskQueue;
const signal = 'look' satisfies (typeof look)['name'];
const atOnce = 20;

export function nudgeAutomations(signalWithStart: SignalWithStart): Promise<boolean> {
  return signalWithStart<typeof automationDispatcher>(
    'automationDispatcher' satisfies (typeof automationDispatcher)['name'],
    { workflowId: 'automation-dispatcher', taskQueue, args: [], signal },
  );
}

export async function signalEnrollments(
  signalWithStart: SignalWithStart,
  enrollmentIds: readonly string[],
): Promise<void> {
  for (let start = 0; start < enrollmentIds.length; start += atOnce) {
    const answers = await Promise.all(
      enrollmentIds.slice(start, start + atOnce).map((enrollmentId) =>
        signalWithStart<typeof automationEnrollment>(
          'automationEnrollment' satisfies (typeof automationEnrollment)['name'],
          {
            workflowId: `automation-enrollment-${enrollmentId}`,
            taskQueue,
            args: [enrollmentId],
            signal,
          },
        ),
      ),
    );
    if (answers.includes(false)) {
      return;
    }
  }
}

export function signalDigest(signalWithStart: SignalWithStart, digestId: string): Promise<boolean> {
  return signalWithStart<typeof automationDigest>(
    'automationDigest' satisfies (typeof automationDigest)['name'],
    { workflowId: `automation-digest-${digestId}`, taskQueue, args: [digestId], signal },
  );
}

export function runAutomationTest(
  signalWithStart: SignalWithStart,
  testId: string,
): Promise<boolean> {
  return signalWithStart<typeof automationTest>(
    'automationTest' satisfies (typeof automationTest)['name'],
    { workflowId: `automation-test-${testId}`, taskQueue, args: [testId], signal },
  );
}
