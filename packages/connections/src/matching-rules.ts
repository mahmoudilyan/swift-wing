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
  chooseDetails: ChooseDetails;
};

export const matchingRules: Record<AdPlatformName, MatchingRules> = {
  linkedin: {
    chooseDetails: chooseForLinkedin,
    toMatchDetails: toLinkedinDetails,
  },
  meta: {
    chooseDetails: chooseForMeta,
    toMatchDetails: toMetaDetails,
  },
  google_ads: {
    chooseDetails: chooseForGoogle,
    toMatchDetails: toGoogleDetails,
  },
};
