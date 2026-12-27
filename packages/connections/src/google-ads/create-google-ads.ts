import type { AdPlatform } from '../ad-platform.ts';
import { buildAdPlatform } from '../build-ad-platform.ts';
import { createSend } from '../http.ts';
import type { PlatformDependencies } from '../http.ts';
import { toGoogleDetails } from '../match-keys.ts';
import type { GoogleAdsSettings } from '../platform-settings.ts';
import { readGoogleProblem } from './errors.ts';
import { createGoogleAdsOAuth } from './oauth.ts';
import { createGoogleAdsRequests, minimumPeople } from './requests.ts';

export function createGoogleAds(
  settings: GoogleAdsSettings,
  dependencies: PlatformDependencies,
): AdPlatform {
  const send = createSend({
    platform: 'google_ads',
    dependencies,
    readProblem: readGoogleProblem,
  });
  return buildAdPlatform({
    name: 'google_ads',
    oauth: createGoogleAdsOAuth({ settings, dependencies, send }),
    limits: {
      batchSize: 10_000,
      minimumPeople,
      matchingHours: 48,
      resendAfterDays: 360,
      firstResultMs: 30 * 60_000,
      acceptsFoundDetails: false,
    },
    toMatchDetails: toGoogleDetails,
    requests: createGoogleAdsRequests({ settings, dependencies, send }),
  });
}
