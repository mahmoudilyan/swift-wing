import type { JobKind, JobListActivities } from '../scheduled-jobs.ts';
import type { TaskQueue } from '../task-queues.ts';
import { maintenanceTaskQueue, taskQueues } from '../task-queues.ts';
import type { Activities, AreaContext, CreateAreaActivities } from './area-activities.ts';

export type QueueActivities = Readonly<Record<TaskQueue, Activities>>;

const jobKinds = ['maintenance', 'purge'] as const satisfies readonly JobKind[];

export function collectActivities(
  areas: readonly CreateAreaActivities[],
  context: AreaContext,
): QueueActivities {
  const collected: Record<TaskQueue, Activities> = {
    enrichment: {},
    'people-search': {},
    lists: {},
    automations: {},
    audiences: {},
    maintenance: {},
  };
  const jobNames: Record<JobKind, string[]> = { maintenance: [], purge: [] };

  function add(taskQueue: TaskQueue, activities: Activities) {
    for (const [name, activity] of Object.entries(activities)) {
      if (name in collected[taskQueue]) {
        throw new Error(`Two areas have an activity ${name} on the queue ${taskQueue}`);
      }
      collected[taskQueue][name] = activity;
    }
  }

  const listed: JobListActivities = { listJobs: (kind) => Promise.resolve(jobNames[kind]) };
  add(maintenanceTaskQueue, listed);
  for (const createArea of areas) {
    const area = createArea(context);
    for (const taskQueue of taskQueues) {
      add(taskQueue, area.activities?.[taskQueue] ?? {});
    }
    for (const kind of jobKinds) {
      const jobs = area[kind] ?? {};
      add(maintenanceTaskQueue, jobs);
      jobNames[kind].push(...Object.keys(jobs));
    }
  }
  return collected;
}
