import { z } from 'zod';
import type { TechnologySlug } from './technology-catalog.ts';

export const defaultStoreSeconds = 2;
export const storePaceSchema = z.object({
  STORE_PACE_SECONDS: z.coerce.number().min(0.5).max(600).default(defaultStoreSeconds),
});

const hostedTogether = [
  'salla',
  'zid',
  'youcan',
  'storeep',
  'shopify',
  'tabby',
  'tamara',
  'mispay',
] as const satisfies readonly TechnologySlug[];
const visitsForEachAdded = 1.25;
const secondsElsewhere = 0.1;

export function estimateCheckSeconds({
  companyCount,
  storeSeconds,
  technologies,
}: {
  companyCount: number;
  storeSeconds: number;
  technologies: readonly TechnologySlug[];
}) {
  const isHosted = technologies.some((slug) => hostedTogether.some((hosted) => hosted === slug));
  const seconds = isHosted ? storeSeconds : secondsElsewhere;
  return Math.ceil(companyCount * visitsForEachAdded * seconds);
}
