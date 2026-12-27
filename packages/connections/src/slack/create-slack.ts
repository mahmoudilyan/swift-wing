import type { SlackDestination } from '../destination.ts';
import { createSend } from '../http.ts';
import type { PlatformDependencies } from '../http.ts';
import type { SlackSettings } from '../platform-settings.ts';
import { readSlackProblem } from './errors.ts';
import { createSlackOAuth } from './oauth.ts';
import { createSlackRequests } from './requests.ts';

export function createSlack(
  settings: SlackSettings,
  dependencies: PlatformDependencies,
): SlackDestination {
  const send = createSend({ platform: 'slack', dependencies, readProblem: readSlackProblem });
  const { oauth, readPlace } = createSlackOAuth({ settings, dependencies, send });
  return {
    name: 'slack',
    oauth,
    readPlace: ({ accessToken }) => readPlace(accessToken),
    ...createSlackRequests({ settings, send }),
  };
}
