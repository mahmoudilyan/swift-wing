import { createEnrichmentActivities } from '../enrichment-activities.ts';
import type { AreaActivities } from './area-activities.ts';

export function createRunsActivities(): AreaActivities {
  return { activities: { enrichment: createEnrichmentActivities(new Map()) } };
}
