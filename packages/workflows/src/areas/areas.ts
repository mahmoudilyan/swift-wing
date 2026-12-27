import type { CreateAreaActivities } from './area-activities.ts';
import { createAudiencesActivities } from './audiences-activities.ts';
import { createAutomationsActivities } from './automations-activities.ts';
import { createBillingArea } from './billing-activities.ts';
import { createListsActivities } from './lists-activities.ts';
import { createRunsActivities } from './runs-activities.ts';

export const areas: readonly CreateAreaActivities[] = [
  createRunsActivities,
  createListsActivities,
  createBillingArea(),
  createAudiencesActivities,
  createAutomationsActivities,
];
