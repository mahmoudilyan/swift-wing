import type { AdPlatform } from '../ad-platform.ts';
import { buildAdPlatform } from '../build-ad-platform.ts';
import { createSend } from '../http.ts';
import type { PlatformDependencies } from '../http.ts';
import { matchingRules } from '../matching-rules.ts';
import type { MetaSettings } from '../platform-settings.ts';
import { readMetaProblem } from './errors.ts';
import { createMetaOAuth } from './oauth.ts';
import { createMetaRequests } from './requests.ts';

export function createMeta(settings: MetaSettings, dependencies: PlatformDependencies): AdPlatform {
  const send = createSend({ platform: 'meta', dependencies, readProblem: readMetaProblem });
  return buildAdPlatform({
    name: 'meta',
    oauth: createMetaOAuth({ settings, dependencies, send }),
    limits: {
      batchSize: 10_000,
      minimumPeople: undefined,
      matchingHours: 24,
      resendAfterDays: undefined,
      firstResultMs: 5 * 60_000,
      acceptsFoundDetails: matchingRules.meta.acceptsFoundDetails,
    },
    toMatchDetails: matchingRules.meta.toMatchDetails,
    requests: createMetaRequests({ settings, dependencies, send }),
  });
}
