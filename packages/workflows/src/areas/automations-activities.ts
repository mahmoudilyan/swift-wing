import {
  createConnectionAccess,
  readConnectionSettings,
  readWebhookSettings,
} from '@swift-wing/connections';
import type { FindAddresses } from '@swift-wing/connections';
import {
  closeDigest,
  failStep,
  moveWorkflowTest,
  openStep,
  purgeDeletedWorkflows,
  purgeEvents,
  purgeWorkflowTests,
  stopWorkflowTest,
} from '@swift-wing/database';
import type { RunReference, TestAnswer } from '@swift-wing/database';
import type {
  AutomationActivities,
  AutomationTestActivities,
} from '../automations/automation-activity-types.ts';
import type { AutomationTools } from '../automations/automation-tools.ts';
import { askHubspot } from '../automations/ask-hubspot.ts';
import { createDispatchOnce } from '../automations/dispatch-once.ts';
import { createFailDigest, createPostDigest, createSendStep } from '../automations/send-step.ts';
import { nudgeAutomations, signalDigest } from '../automations/signal-automations.ts';
import { signalRun } from '../client/signal-run.ts';
import { keepAlive } from '../runs/keep-alive.ts';
import type { AreaActivities, AreaContext, Job } from './area-activities.ts';

const dayMs = 24 * 60 * 60_000;

export function createAutomationTools(
  { database, environment, log, now, signalWithStart }: AreaContext,
  findAddresses?: FindAddresses,
): AutomationTools {
  const settings = readConnectionSettings(environment);
  return {
    access: createConnectionAccess({ database, settings, log, now }),
    database,
    findAddresses,
    log,
    now,
    signalWithStart,
    webhooks: readWebhookSettings(environment),
  };
}

export function createAutomationActivities(tools: AutomationTools): AutomationActivities {
  const { access, database, now, signalWithStart } = tools;
  const { platformsSetUp } = access;
  const dispatchOnce = createDispatchOnce(tools);
  return {
    dispatchOnce: () => keepAlive(dispatchOnce()),
    openEnrollmentStep: async (enrollmentId) => {
      const step = await openStep(database, { enrollmentId, at: now(), platformsSetUp });
      if (step.kind === 'wait' && step.digestId !== undefined) {
        await signalDigest(signalWithStart, step.digestId);
      }
      return step;
    },
    sendStep: createSendStep(tools),
    failSend: (stepResultId) => failStep(database, { stepResultId, at: now() }),
    closeDigest: (digestId) => closeDigest(database, { digestId, at: now() }),
    postDigest: createPostDigest(tools),
    failDigest: createFailDigest(tools),
  };
}

export function createAutomationTestActivities({
  access,
  database,
  now,
  signalWithStart,
}: Pick<
  AutomationTools,
  'access' | 'database' | 'now' | 'signalWithStart'
>): AutomationTestActivities {
  async function signalRuns(runs: readonly RunReference[]) {
    for (const run of runs) {
      await signalRun(signalWithStart, run);
    }
  }
  const { platformsSetUp } = access;

  async function moveTest(testId: string, answer?: TestAnswer): Promise<{ isOver: boolean }> {
    const move = await moveWorkflowTest(database, {
      ...{ testId, at: now(), platformsSetUp },
      ...(answer === undefined ? {} : { answer }),
    });
    switch (move.kind) {
      case 'ended':
        await signalRuns(move.endedRuns);
        return { isOver: true };
      case 'wait':
        await signalRuns(move.run === undefined ? [] : [move.run]);
        return { isOver: false };
      case 'ask': {
        const { stepId } = move;
        const asked = await askHubspot(access, move);
        return asked.kind === 'answered'
          ? moveTest(testId, { stepId, isInHubspot: asked.isInHubspot })
          : { isOver: false };
      }
    }
  }

  return {
    moveAutomationTest: (testId) => moveTest(testId),
    stopAutomationTest: async (testId) => {
      await signalRuns(await stopWorkflowTest(database, { testId, at: now() }));
    },
  };
}

function createPurge({ database, now }: AreaContext): Record<string, Job> {
  const daysAgo = (days: number) => ({ before: new Date(now().getTime() - days * dayMs) });
  return {
    async purgeAutomations() {
      await purgeDeletedWorkflows(database, daysAgo(30));
      await purgeWorkflowTests(database, daysAgo(30));
      await purgeEvents(database, daysAgo(7));
    },
  };
}

export function createAutomationsActivities(context: AreaContext): AreaActivities {
  const { signalWithStart } = context;
  const tools = createAutomationTools(context);
  return {
    activities: {
      automations: {
        ...createAutomationActivities(tools),
        ...createAutomationTestActivities(tools),
      },
    },
    maintenance: {
      async nudgeAutomations() {
        await nudgeAutomations(signalWithStart);
      },
    },
    purge: createPurge(context),
  };
}
