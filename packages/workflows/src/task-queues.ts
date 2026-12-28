export const taskQueues = [
  'enrichment',
  'people-search',
  'lists',
  'automations',
  'audiences',
  'maintenance',
] as const;

export type TaskQueue = (typeof taskQueues)[number];

export const enrichmentTaskQueue = 'enrichment' satisfies TaskQueue;
export const maintenanceTaskQueue = 'maintenance' satisfies TaskQueue;
