import type { ConnectedPlace, OAuthClient } from './oauth-client.ts';
import type { DestinationName } from './platform-error.ts';

export type Destination = {
  name: DestinationName;
  oauth: OAuthClient;
  readPlace: (input: { accessToken: string }) => Promise<ConnectedPlace>;
};

export type HubspotContact = {
  traceId: string;
  email: string;
  properties: Readonly<Record<string, string>>;
};

export type HubspotContactResult = {
  traceId: string;
  outcome: 'created' | 'updated' | 'refused';
  property: string | undefined;
  platformCode: string | undefined;
};

export type HubspotQuestion = { emails: readonly string[]; domains: readonly string[] };

export type HubspotRecord = { isCustomer: boolean };

export type HubspotRecords = {
  people: ReadonlyMap<string, HubspotRecord>;
  companies: ReadonlyMap<string, HubspotRecord>;
};

export type HubspotDestination = Destination & {
  name: 'hubspot';
  listContactProperties: (input: {
    accessToken: string;
  }) => Promise<readonly { name: string; label: string }[]>;
  upsertContacts: (input: {
    accessToken: string;
    contacts: readonly HubspotContact[];
  }) => Promise<readonly HubspotContactResult[]>;
  findRecords: (input: HubspotQuestion & { accessToken: string }) => Promise<HubspotRecords>;
};

export type SlackPostResult =
  | { outcome: 'posted' }
  | { outcome: 'channel_missing' }
  | { outcome: 'not_sent'; retryAfterMs: number }
  | { outcome: 'unknown' };

export type SlackDestination = Destination & {
  name: 'slack';
  listChannels: (input: {
    accessToken: string;
  }) => Promise<readonly { id: string; name: string; isPrivate: boolean }[]>;
  postMessage: (input: {
    accessToken: string;
    channelId: string;
    text: string;
  }) => Promise<SlackPostResult>;
};
