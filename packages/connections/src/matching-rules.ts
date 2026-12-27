import type { AdPlatform } from './ad-platform.ts';
import { toGoogleDetails, toLinkedinDetails, toMetaDetails } from './match-keys.ts';
import type { AdPlatformName } from './platform-error.ts';

export type MatchingRules = Pick<AdPlatform, 'toMatchDetails'> & { acceptsFoundDetails: boolean };

export const matchingRules: Record<AdPlatformName, MatchingRules> = {
  linkedin: { acceptsFoundDetails: true, toMatchDetails: toLinkedinDetails },
  meta: { acceptsFoundDetails: true, toMatchDetails: toMetaDetails },
  google_ads: { acceptsFoundDetails: false, toMatchDetails: toGoogleDetails },
};
