import {
  condition,
  continueAsNew,
  defineSignal,
  isCancellation,
  proxyActivities,
  setHandler,
  sleep,
  workflowInfo,
} from '@temporalio/workflow';
import type {
  AutomationActivities,
  AutomationTestActivities,
} from './automation-activity-types.ts';

const rounds = proxyActivities<Pick<AutomationActivities, 'dispatchOnce'>>({
  startToCloseTimeout: '5 minutes',
  heartbeatTimeout: '1 minute',
  retry: { maximumAttempts: 1 },
});
const records = proxyActivities<
  Pick<AutomationActivities, 'openEnrollmentStep' | 'failSend' | 'closeDigest' | 'failDigest'>
>({
  startToCloseTimeout: '1 minute',
  retry: { initialInterval: '1 second', maximumInterval: '1 minute' },
});
const sends = proxyActivities<Pick<AutomationActivities, 'sendStep' | 'postDigest'>>({
  startToCloseTimeout: '1 minute',
  scheduleToCloseTimeout: '24 hours',
  retry: { initialInterval: '5 seconds', backoffCoefficient: 2, maximumInterval: '15 minutes' },
});
const tests = proxyActivities<AutomationTestActivities>({
  startToCloseTimeout: '30 seconds',
  retry: { initialInterval: '1 second', maximumInterval: '10 seconds' },
});

const shortestWaitMs = 1000;
const longestTestMs = 5 * 60_000;

export const look = defineSignal('look');

async function attempt<Result>(work: () => Promise<Result>) {
  try {
    return { result: await work() };
  } catch (error) {
    if (isCancellation(error)) {
      throw error;
    }
    return undefined;
  }
}

export async function automationDispatcher(): Promise<void> {
  let isNudged = false;
  setHandler(look, () => {
    isNudged = true;
  });
  while (!workflowInfo().continueAsNewSuggested) {
    isNudged = false;
    const round = await attempt(rounds.dispatchOnce);
    await condition(() => isNudged, round?.result.isBusy ? '2 seconds' : '10 seconds');
  }
  await continueAsNew<typeof automationDispatcher>();
}

export async function automationEnrollment(enrollmentId: string): Promise<void> {
  let isChanged = false;
  setHandler(look, () => {
    isChanged = true;
  });
  while (!workflowInfo().continueAsNewSuggested) {
    isChanged = false;
    const step = await records.openEnrollmentStep(enrollmentId);
    if (step.kind === 'ended') {
      return;
    }
    if (step.kind === 'wait') {
      await condition(() => isChanged, Math.max(step.waitMs, shortestWaitMs));
    } else if ((await attempt(() => sends.sendStep(step.stepResultId))) === undefined) {
      await records.failSend(step.stepResultId);
    }
  }
  await continueAsNew<typeof automationEnrollment>(enrollmentId);
}

export async function automationDigest(digestId: string): Promise<void> {
  setHandler(look, () => undefined);
  for (;;) {
    const digest = await records.closeDigest(digestId);
    if (digest.kind === 'ended') {
      return;
    }
    if (digest.kind === 'gather') {
      await sleep(Math.max(digest.waitMs, shortestWaitMs));
    } else if ((await attempt(() => sends.postDigest(digestId))) === undefined) {
      await records.failDigest(digestId);
    }
  }
}

export async function automationTest(testId: string): Promise<void> {
  setHandler(look, () => undefined);
  const endsAt = Date.now() + longestTestMs;
  while (Date.now() < endsAt) {
    const { isOver } = await tests.moveAutomationTest(testId);
    if (isOver) {
      return;
    }
    await sleep(shortestWaitMs);
  }
  await tests.stopAutomationTest(testId);
}
