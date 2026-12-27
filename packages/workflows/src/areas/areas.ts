import type { CreateAreaActivities } from './area-activities.ts';
import { createRunsActivities } from './runs-activities.ts';

export const areas: readonly CreateAreaActivities[] = [createRunsActivities];
