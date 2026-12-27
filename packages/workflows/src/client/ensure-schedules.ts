import { ScheduleAlreadyRunning, ScheduleOverlapPolicy } from '@temporalio/client';
import type { Client, ScheduleOptions } from '@temporalio/client';
import type { JobKind } from '../scheduled-jobs.ts';
import { maintenanceTaskQueue } from '../task-queues.ts';

const schedules: Record<JobKind, Pick<ScheduleOptions, 'scheduleId' | 'spec' | 'policies'>> = {
  maintenance: {
    scheduleId: 'swift-wing-maintenance',
    spec: { intervals: [{ every: '1 minute' }] },
    policies: { catchupWindow: '1 minute' },
  },
  purge: {
    scheduleId: 'swift-wing-purge',
    spec: { calendars: [{ hour: 2, minute: 30 }] },
    policies: { catchupWindow: '1 day' },
  },
};

const longestRun: Record<JobKind, '10 minutes' | '12 hours'> = {
  maintenance: '10 minutes',
  purge: '12 hours',
};

async function ensureSchedule(client: Client, kind: JobKind) {
  const { policies, ...schedule } = schedules[kind];
  try {
    await client.schedule.create({
      ...schedule,
      policies: { ...policies, overlap: ScheduleOverlapPolicy.SKIP },
      action: {
        type: 'startWorkflow',
        workflowType: 'runScheduledJobs',
        workflowId: schedule.scheduleId,
        args: [kind],
        taskQueue: maintenanceTaskQueue,
        workflowExecutionTimeout: longestRun[kind],
      },
    });
  } catch (error) {
    if (!(error instanceof ScheduleAlreadyRunning)) {
      throw error;
    }
  }
}

export async function ensureSchedules(client: Client) {
  await Promise.all([ensureSchedule(client, 'maintenance'), ensureSchedule(client, 'purge')]);
}
