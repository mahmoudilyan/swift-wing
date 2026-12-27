import type { AdPlatform } from './ad-platform.ts';
import {
  chooseForGoogle,
  chooseForLinkedin,
  chooseForMeta,
  toGoogleDetails,
  toLinkedinDetails,
  toMetaDetails,
} from './match-keys.ts';
import type { ChooseDetails } from './match-keys.ts';
import type { AdPlatformName } from './platform-error.ts';

export type MatchingRules = Pick<AdPlatform, 'toMatchDetails'> & {
  acceptsFoundDetails: boolean;
  chooseDetails: ChooseDetails;
};

export const matchingRules: Record<AdPlatformName, MatchingRules> = {
  linkedin: {
    acceptsFoundDetails: true,
    chooseDetails: chooseForLinkedin,
    toMatchDetails: toLinkedinDetails,
  },
  meta: {
    acceptsFoundDetails: true,
    chooseDetails: chooseForMeta,
    toMatchDetails: toMetaDetails,
  },
  google_ads: {
    acceptsFoundDetails: false,
    chooseDetails: chooseForGoogle,
    toMatchDetails: toGoogleDetails,
  },
};
