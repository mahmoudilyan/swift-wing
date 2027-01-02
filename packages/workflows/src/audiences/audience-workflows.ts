import {
  continueAsNew,
  defineSignal,
  proxyActivities,
  setHandler,
  sleep,
} from '@temporalio/workflow';
import type { SyncFailure } from '@swift-wing/database';
import type { AudienceActivities, Plan, Reference } from './audience-activity-types.ts';
import { createPatience, repeatRequest } from './repeat-request.ts';
import type { Patience } from './repeat-request.ts';

const records = proxyActivities<AudienceActivities>({
  startToCloseTimeout: '1 minute',
  retry: { initialInterval: '1 second', maximumInterval: '1 minute' },
});
const plans = proxyActivities<AudienceActivities>({
  startToCloseTimeout: '30 minutes',
  heartbeatTimeout: '1 minute',
  retry: { initialInterval: '1 second', maximumInterval: '1 minute' },
});
const requests = proxyActivities<AudienceActivities>({
  startToCloseTimeout: '5 minutes',
  scheduleToCloseTimeout: '1 day',
  retry: { initialInterval: '5 seconds', backoffCoefficient: 2, maximumInterval: '5 minutes' },
});

const batchesPerRun = 500;
const mostRepairs = 2;
const mostStops = 3;
const longestAnswerPauseMs = 3_600_000;
const answerPauseGrowth = 1.3;

const requested = defineSignal<[isUrgent?: boolean]>('requested');

type Inbox = { isRequested: boolean; isUrgent: boolean };
type Sent =
  | { status: 'finished' }
  | { status: 'stopped' }
  | { status: 'missing' }
  | { status: 'failed'; failure: SyncFailure };
type Progress = Reference & { batches: number; isSent: boolean; patience: Patience };

async function sendPlan(progress: Progress, plan: Plan): Promise<Sent | { status: 'replan' }> {
  const { targetId, syncId } = progress;
  for (;;) {
    const result = await repeatRequest(
      (retried) => requests.sendAudienceBatch({ targetId, syncId, plan, ...retried }),
      progress.patience,
    );
    if (result.status !== 'sent') {
      return result.status === 'done' ? { status: 'finished' } : result;
    }
    progress.isSent = true;
    progress.batches += 1;
    progress.patience = createPatience();
    if (progress.batches >= batchesPerRun) {
      await continueAsNew<typeof audienceSync>(targetId);
    }
  }
}

async function planAndSend(progress: Progress): Promise<Sent> {
  const { targetId, syncId } = progress;
  for (;;) {
    const planned = await plans.planAudienceSync({ targetId, syncId });
    if (planned.status === 'stopped') {
      return planned;
    }
    const result = await sendPlan(progress, planned.plan);
    if (result.status !== 'replan') {
      return result;
    }
  }
}

async function makeAndSend(progress: Progress): Promise<Sent> {
  const { targetId, syncId } = progress;
  const made = await repeatRequest((retried) =>
    requests.ensureAudience({ targetId, syncId, ...retried }),
  );
  if (made.status !== 'ready') {
    return made;
  }
  if (made.settleMs > 0) {
    await sleep(made.settleMs);
  }
  return planAndSend(progress);
}

async function runSync(reference: Reference): Promise<'ended' | 'stopped'> {
  const progress: Progress = {
    ...reference,
    batches: 0,
    isSent: false,
    patience: createPatience(),
  };
  let result = await makeAndSend(progress);
  for (let repairs = 0; result.status === 'missing' && repairs < mostRepairs; repairs += 1) {
    await records.forgetAudience(reference);
    result = await makeAndSend(progress);
  }
  if (result.status === 'finished') {
    await records.finishAudienceSync({ ...reference, isSent: progress.isSent });
    return 'ended';
  }
  if (result.status === 'stopped') {
    return 'stopped';
  }
  const failure = result.status === 'missing' ? 'refused' : result.failure;
  await records.failAudienceSync({ ...reference, failure });
  return 'ended';
}

async function takePeopleOut(targetId: string): Promise<'ended' | 'failed'> {
  const planned = await plans.planRemovals({ targetId });
  if (planned.status === 'stopped') {
    return 'ended';
  }
  const { planId } = planned;
  for (;;) {
    const result = await repeatRequest((retried) =>
      requests.sendRemovalBatch({ targetId, planId, ...retried }),
    );
    if (result.status === 'failed') {
      await records.failRemovals({ targetId, planId, failure: result.failure });
      return 'failed';
    }
    if (result.status === 'stopped') {
      return 'ended';
    }
    if (result.status !== 'sent') {
      await records.finishRemovals({ targetId, planId });
      return 'ended';
    }
  }
}

async function syncUntilIdle(targetId: string, inbox: Inbox) {
  let stops = 0;
  while (stops < mostStops) {
    inbox.isUrgent = false;
    const start = await records.beginAudienceSync(targetId);
    if (start.status === 'idle') {
      return;
    }
    if (start.status === 'removals') {
      const outcome = await takePeopleOut(targetId);
      inbox.isRequested = outcome === 'failed' ? inbox.isUrgent : inbox.isRequested;
      return;
    }
    const outcome = await runSync({ targetId, syncId: start.syncId });
    stops = outcome === 'stopped' ? stops + 1 : 0;
  }
}

export async function audienceSync(targetId: string): Promise<void> {
  const inbox: Inbox = { isRequested: true, isUrgent: false };
  setHandler(requested, (isUrgent = false) => {
    inbox.isRequested = true;
    inbox.isUrgent ||= isUrgent;
  });
  while (inbox.isRequested) {
    inbox.isRequested = false;
    await syncUntilIdle(targetId, inbox);
  }
}

export async function audienceResult(targetId: string): Promise<void> {
  setHandler(requested, () => undefined);
  let waitingSince = '';
  let pauseMs = 0;
  for (;;) {
    const answer = await repeatRequest((retried) =>
      requests.readAudienceAnswer({ targetId, ...retried }),
    );
    if (answer.status !== 'waiting') {
      return;
    }
    pauseMs =
      answer.waitingSince === waitingSince ? pauseMs * answerPauseGrowth : answer.firstWaitMs;
    ({ waitingSince } = answer);
    await sleep(Math.min(Math.round(pauseMs), longestAnswerPauseMs));
  }
}

export async function audienceRemove(targetId: string): Promise<void> {
  setHandler(requested, () => undefined);
  const result = await repeatRequest((retried) =>
    requests.removeAudience({ targetId, ...retried }),
  );
  if (result.status === 'failed' && result.failure === 'no_answer') {
    await records.failAudienceRemoval({ targetId });
  }
}

export async function connectionClose(connectionId: string): Promise<void> {
  setHandler(requested, () => undefined);
  await repeatRequest(async () => {
    await requests.revokeConnection(connectionId);
    return { status: 'revoked' };
  });
  await records.forgetConnection(connectionId);
}
