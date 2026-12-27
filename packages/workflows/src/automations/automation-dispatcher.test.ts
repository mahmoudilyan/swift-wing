import { MockActivityEnvironment } from '@temporalio/testing';
import { expect, it, vi } from 'vitest';
import { openAutomations } from '../../tests/open-automations.ts';
import { nudgeAutomations } from '../client/index.ts';

const automations = await openAutomations();

async function readRoundTimeouts() {
  const handle = automations.getTemporal().client.workflow.getHandle('automation-dispatcher');
  const { events } = await handle.fetchHistory();
  return (events ?? []).flatMap(({ activityTaskScheduledEventAttributes: scheduled }) =>
    scheduled ? [Number(scheduled.heartbeatTimeout?.seconds ?? 0)] : [],
  );
}

it('notices within a minute that a killed worker left a round open', async () => {
  await automations.withWorker(async () => {
    await nudgeAutomations(automations.signalWithStart);
    await vi.waitFor(async () => {
      expect(await readRoundTimeouts()).toContain(60);
    }, 30_000);
    await automations.getTemporal().client.workflow.getHandle('automation-dispatcher').terminate();
  });
});

it('tells Temporal that a round still works', async () => {
  const environment = new MockActivityEnvironment();
  const beat = vi.fn();
  environment.on('heartbeat', beat);

  await environment.run(automations.openActivities().dispatchOnce);

  expect(beat).toHaveBeenCalled();
});
