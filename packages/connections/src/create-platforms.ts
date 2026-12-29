import type { AdPlatform } from './ad-platform.ts';
import type { CalendlyAccount } from './calendly/calendly-account.ts';
import { createCalendly } from './calendly/create-calendly.ts';
import type { HubspotDestination, SlackDestination } from './destination.ts';
import { createGoogleAds } from './google-ads/create-google-ads.ts';
import type { PlatformDependencies } from './http.ts';
import { createHubspot } from './hubspot/create-hubspot.ts';
import { createLinkedin } from './linkedin/create-linkedin.ts';
import { createMeta } from './meta/create-meta.ts';
import type { ConnectionSettings } from './platform-settings.ts';
import { createSlack } from './slack/create-slack.ts';

export type Platforms = {
  linkedin: AdPlatform | undefined;
  meta: AdPlatform | undefined;
  google_ads: AdPlatform | undefined;
  hubspot: HubspotDestination | undefined;
  slack: SlackDestination | undefined;
  calendly: CalendlyAccount | undefined;
};

export function createPlatforms(
  settings: ConnectionSettings,
  dependencies: PlatformDependencies,
): Platforms {
  return {
    linkedin: settings.linkedin && createLinkedin(settings.linkedin, dependencies),
    meta: settings.meta && createMeta(settings.meta, dependencies),
    google_ads: settings.google_ads && createGoogleAds(settings.google_ads, dependencies),
    hubspot: settings.hubspot && createHubspot(settings.hubspot, dependencies),
    slack: settings.slack && createSlack(settings.slack, dependencies),
    calendly: settings.calendly && createCalendly(settings.calendly, dependencies),
  };
}
