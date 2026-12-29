import type { HubspotAccount } from './hubspot-records.ts';
import type { LeadField, LookupOutput } from './lead-fields.ts';

export const adPlatforms = ['linkedin', 'meta', 'google_ads'] as const;
export const platforms = [...adPlatforms, 'hubspot', 'slack', 'calendly'] as const;
export type AdPlatform = (typeof adPlatforms)[number];
export type Platform = (typeof platforms)[number];

export const platformLabels: Record<Platform, string> = {
  linkedin: 'LinkedIn',
  meta: 'Meta',
  google_ads: 'Google Ads',
  hubspot: 'HubSpot',
  slack: 'Slack',
  calendly: 'Calendly',
};

export function isAdPlatform(platform: Platform): platform is AdPlatform {
  const names: readonly Platform[] = adPlatforms;
  return names.includes(platform);
}

export const accountStates = ['not_set_up', 'not_connected', 'signed_out', 'connected'] as const;
export type AccountState = (typeof accountStates)[number];

export type WorkflowListOption = {
  id: string;
  name: string;
  live: boolean;
  columns: readonly {
    id: string;
    name: string;
    field: LeadField | null;
    output: LookupOutput | null;
  }[];
};

export type WorkflowContext = {
  now: Date;
  isSample: boolean;
  lists: readonly WorkflowListOption[];
  audiences: readonly {
    id: string;
    name: string;
    platforms: readonly { platform: AdPlatform; state: AccountState }[];
  }[];
  signals?: readonly { id: string; name: string }[];
  accounts: { hubspot: HubspotAccount; slack: { state: AccountState } };
  webhooks: { setUp: boolean; allowsPrivate: boolean };
};
