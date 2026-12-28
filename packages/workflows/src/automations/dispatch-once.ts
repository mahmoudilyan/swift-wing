import {
  activateEnrollments,
  deliverNextEvent,
  hasOpenLookups,
  hideRowValues,
  listLookupGroups,
  listOverdueDigests,
  resumeBlockedWorkflowRuns,
  startLookupRun,
  startNextSchedule,
  stopOldWorkflowTests,
  wakeOverdue,
  wakeSettledLookups,
} from '@swift-wing/database';
import type { DeliveredEvent, LookupGroup } from '@swift-wing/database';
import { signalRun } from '../client/signal-run.ts';
import type { AutomationTools } from './automation-tools.ts';
import { signalDigest, signalEnrollments } from './signal-automations.ts';

type Tools = Pick<AutomationTools, 'database' | 'log' | 'now' | 'signalWithStart'>;
type Duty = (tools: Tools) => Promise<boolean>;

const eventsAtOnce = 100;
const schedulesAtOnce = 100;
const enrollmentsAtOnce = 200;
const answersAtOnce = 500;
const digestsAtOnce = 100;

function noteDelivery(log: Tools['log'], delivered: Exclude<DeliveredEvent, { status: 'none' }>) {
  const { eventId } = delivered;
  switch (delivered.status) {
    case 'too_deep':
      log('warn', 'Workflows start each other in a circle, so no more leads start', { eventId });
      break;
    case 'retry':
    case 'failed':
      log(
        delivered.status === 'failed' ? 'error' : 'warn',
        delivered.status === 'failed'
          ? 'An event was given up'
          : 'An event is tried again in a while',
        { eventId, reason: hideRowValues(delivered.error) },
      );
      break;
    case 'delivered':
  }
}

const enrollFromEvents: Duty = async ({ database, log, now }) => {
  for (let count = 0; count < eventsAtOnce; count += 1) {
    const delivered = await deliverNextEvent(database, { at: now() });
    if (delivered.status === 'none') {
      return false;
    }
    noteDelivery(log, delivered);
  }
  return true;
};

const startDueSchedules: Duty = async ({ database, log, now }) => {
  const failedIds: string[] = [];
  for (let count = 0; count < schedulesAtOnce; count += 1) {
    const started = await startNextSchedule(database, { at: now(), exceptIds: failedIds });
    if (started === undefined) {
      return false;
    }
    if (started.error !== undefined) {
      const { error, workflowId } = started;
      failedIds.push(workflowId);
      log('error', 'A workflow did not start on time', {
        workflowId,
        reason: hideRowValues(error),
      });
    }
  }
  return true;
};

async function startGroup({ database, log, now, signalWithStart }: Tools, group: LookupGroup) {
  try {
    const { enrollmentIds, runIds } = await startLookupRun(database, { ...group, at: now() });
    for (const runId of runIds) {
      await signalRun(signalWithStart, { workspaceId: group.workspaceId, runId });
    }
    await signalEnrollments(signalWithStart, enrollmentIds);
  } catch (error) {
    const { stepId, workflowId } = group;
    log('error', 'The lookups of a workflow did not start', {
      workflowId,
      stepId,
      reason: hideRowValues(error),
    });
  }
}

const startLookupRuns: Duty = async (tools) => {
  const { database, now, signalWithStart } = tools;
  for (const group of await listLookupGroups(database, { at: now() })) {
    await startGroup(tools, group);
  }
  for (const run of await resumeBlockedWorkflowRuns(database)) {
    await signalRun(signalWithStart, run);
  }
  return false;
};

const continueAfterLookups: Duty = async ({ database, now, signalWithStart }) => {
  const enrollmentIds = await wakeSettledLookups(database, { at: now(), limit: answersAtOnce });
  await signalEnrollments(signalWithStart, enrollmentIds);
  return enrollmentIds.length === answersAtOnce || (await hasOpenLookups(database, now()));
};

const startEnrollments: Duty = async ({ database, now, signalWithStart }) => {
  const started = await activateEnrollments(database, { at: now(), limit: enrollmentsAtOnce });
  await signalEnrollments(signalWithStart, started);
  return started.length > 0;
};

const repairLostSignals: Duty = async ({ database, now, signalWithStart }) => {
  const overdue = await wakeOverdue(database, { at: now(), limit: enrollmentsAtOnce });
  await signalEnrollments(signalWithStart, overdue);
  for (const digestId of await listOverdueDigests(database, { at: now(), limit: digestsAtOnce })) {
    await signalDigest(signalWithStart, digestId);
  }
  for (const run of await stopOldWorkflowTests(database, { at: now() })) {
    await signalRun(signalWithStart, run);
  }
  return overdue.length === enrollmentsAtOnce;
};

const duties: Readonly<Record<string, Duty>> = {
  enrollFromEvents,
  startDueSchedules,
  startLookupRuns,
  continueAfterLookups,
  startEnrollments,
  repairLostSignals,
};

export function createDispatchOnce(tools: Tools) {
  return async (): Promise<{ isBusy: boolean }> => {
    let isBusy = false;
    for (const [duty, work] of Object.entries(duties)) {
      try {
        isBusy = (await work(tools)) || isBusy;
      } catch (error) {
        tools.log('error', 'A part of a workflow round failed', {
          duty,
          reason: hideRowValues(error),
        });
      }
    }
    return { isBusy };
  };
}
