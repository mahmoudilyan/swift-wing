import type { AdPlatform } from '../ad-platform.ts';
import { buildAdPlatform } from '../build-ad-platform.ts';
import { createSend } from '../http.ts';
import type { PlatformDependencies, ReadProblem } from '../http.ts';
import { matchingRules } from '../matching-rules.ts';
import type { LinkedinSettings } from '../platform-settings.ts';
import { readLinkedinProblem } from './errors.ts';
import { createLinkedinOAuth } from './oauth.ts';
import { createLinkedinRequests, minimumPeople } from './requests.ts';

export function createLinkedin(
  settings: LinkedinSettings,
  dependencies: PlatformDependencies,
): AdPlatform {
  const readProblem: ReadProblem = (input) => {
    if (input.answer.status === 426) {
      dependencies.report?.({
        platform: 'linkedin',
        operation: input.operation,
        event: 'api_version_ended',
        count: undefined,
        platformCode: settings.apiVersion,
      });
    }
    return readLinkedinProblem(input);
  };
  const send = createSend({ platform: 'linkedin', dependencies, readProblem });

  return buildAdPlatform({
    name: 'linkedin',
    oauth: createLinkedinOAuth({ settings, dependencies, send }),
    limits: {
      batchSize: 5000,
      minimumPeople,
      matchingHours: 48,
      resendAfterDays: 60,
      firstResultMs: 5 * 60_000,
      acceptsFoundDetails: matchingRules.linkedin.acceptsFoundDetails,
    },
    toMatchDetails: matchingRules.linkedin.toMatchDetails,
    requests: createLinkedinRequests({ settings, send }),
  });
}
