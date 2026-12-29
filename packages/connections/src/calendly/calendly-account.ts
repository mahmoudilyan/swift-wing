import type { ConnectedPlace, OAuthClient } from '../oauth-client.ts';

export type CalendlyMeeting = {
  inviteeId: string;
  change: 'booked' | 'cancelled';
  movedFrom: string | null;
  email: string;
  personName: string | null;
  meetingType: string;
  startsAt: Date;
  happenedAt: Date;
};

export type CalendlyReads = 'organization' | 'user';

type Access = { accessToken: string };

export type CalendlyAccount = {
  name: 'calendly';
  oauth: OAuthClient;
  readPlace: (input: Access) => Promise<ConnectedPlace>;
  subscribe: (
    input: Access & { callbackUrl: string; signingKey: string },
  ) => Promise<{ externalId: string; reads: CalendlyReads }>;
  readSubscription: (
    input: Access & { externalId: string },
  ) => Promise<{ isActive: boolean; isFailing: boolean } | undefined>;
  unsubscribe: (input: Access & { externalId: string }) => Promise<void>;
  listMeetings: (
    input: Access & { reads: CalendlyReads; since: Date; page: string | null },
  ) => Promise<{ meetings: readonly CalendlyMeeting[]; nextPage: string | null }>;
};
