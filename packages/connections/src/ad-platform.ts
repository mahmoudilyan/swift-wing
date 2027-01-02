import type { OAuthClient } from './oauth-client.ts';
import type { AdPlatformName } from './platform-error.ts';

export type AdAccount = {
  id: string;
  name: string;
  currency: string;
  loginAccountId: string | undefined;
  unusable: 'view_only' | 'closed' | 'test' | 'manager' | 'terms_not_accepted' | undefined;
};

export type AdAccountAccess = {
  accessToken: string;
  accountId: string;
  loginAccountId: string | undefined;
};

export type LeadDetails = {
  name: string | undefined;
  company: string | undefined;
  jobTitle: string | undefined;
  email: string | undefined;
  phone: string | undefined;
  countryCode: string | undefined;
};

export type MatchDetails = {
  memberId: string;
  emailHash: string | undefined;
  phoneHash: string | undefined;
  firstName: string | undefined;
  lastName: string | undefined;
  company: string | undefined;
  jobTitle: string | undefined;
  countryCode: string | undefined;
  agreedOn?: string | undefined;
};

export type SendResult = {
  refusedMemberIds: readonly string[];
  requestId: string | undefined;
};

export type AudienceResult =
  | { status: 'waiting' }
  | { status: 'expired' }
  | { status: 'ready' | 'too_small'; matchedCount: number; isExact: boolean };

export type AdPlatformLimits = {
  batchSize: number;
  minimumPeople: number | undefined;
  matchingHours: number;
  resendAfterDays: number | undefined;
  firstResultMs: number;
};

export type SendInput = AdAccountAccess & {
  audienceId: string;
  people: readonly MatchDetails[];
};

export type AdPlatform = {
  name: AdPlatformName;
  oauth: OAuthClient;
  limits: AdPlatformLimits;
  toMatchDetails: (input: { lead: LeadDetails; memberId: string }) => MatchDetails | undefined;
  listAccounts: (input: { accessToken: string; personId: string }) => Promise<readonly AdAccount[]>;
  findAudience: (input: AdAccountAccess & { reference: string }) => Promise<string | undefined>;
  createAudience: (input: AdAccountAccess & { reference: string; name: string }) => Promise<string>;
  renameAudience: (input: AdAccountAccess & { audienceId: string; name: string }) => Promise<void>;
  deleteAudience: (input: AdAccountAccess & { audienceId: string }) => Promise<void>;
  addPeople: (input: SendInput) => Promise<SendResult>;
  removePeople: (input: SendInput) => Promise<SendResult>;
  readResult: (
    input: AdAccountAccess & {
      audienceId: string;
      requestIds: readonly string[];
      usableCount: number;
    },
  ) => Promise<AudienceResult>;
};

export type AudienceRequests = Pick<
  AdPlatform,
  | 'listAccounts'
  | 'findAudience'
  | 'createAudience'
  | 'renameAudience'
  | 'deleteAudience'
  | 'readResult'
> & {
  sendPeople: (action: 'add' | 'remove', input: SendInput) => Promise<SendResult>;
};
