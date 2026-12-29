import type { IntegrationName, IntegrationUse, PlatformConnection } from '@swift-wing/shared';
import type { LoadedIntegrations } from '../app/integrations/describe-integrations.ts';

export const exampleNow = Date.parse('2026-12-28T12:00:00Z');

export function writeId(number: number) {
  return `0193b4c0-0000-7000-8000-${String(number).padStart(12, '0')}`;
}

export function createAccount(change: Partial<PlatformConnection> = {}): PlatformConnection {
  return {
    platform: 'meta',
    state: 'connected',
    connection: {
      id: writeId(1),
      accountName: 'Kestrel Robotics',
      signedOutAt: null,
      signInEndsAt: null,
    },
    needsSignIn: false,
    meetingsOf: null,
    audienceCount: 0,
    workflowCount: 0,
    stoppedAt: null,
    ...change,
  };
}

export function createSignedOut(change: Partial<PlatformConnection> = {}) {
  const signedOutAt = '2026-12-23T09:00:00Z';
  return createAccount({
    state: 'signed_out',
    connection: {
      id: writeId(2),
      accountName: 'Kestrel',
      signedOutAt,
      signInEndsAt: null,
    },
    stoppedAt: signedOutAt,
    ...change,
  });
}

export function createUse(
  integration: IntegrationName,
  kind: IntegrationUse['kind'],
  name: string,
  number = 9,
): IntegrationUse {
  return { integration, kind, name, id: writeId(number) };
}

const missing = { state: 'not_connected', connection: null } as const;

export const freshIntegrations: LoadedIntegrations = {
  isAdmin: true,
  accounts: [
    createAccount({ platform: 'linkedin', ...missing }),
    createAccount({ platform: 'meta', ...missing }),
    createAccount({ platform: 'google_ads', ...missing }),
    createAccount({ platform: 'hubspot', ...missing }),
    createAccount({ platform: 'slack', ...missing }),
    createAccount({ platform: 'calendly', ...missing }),
  ],
  sites: [],
  uses: [],
  activity: [],
  webhook: { setUp: true, addressCount: 0 },
};

export const usedIntegrations: LoadedIntegrations = {
  isAdmin: true,
  accounts: [
    createAccount({ platform: 'linkedin', audienceCount: 2 }),
    createAccount({ platform: 'meta', state: 'not_set_up', connection: null }),
    createAccount({ platform: 'google_ads', ...missing }),
    createAccount({
      platform: 'hubspot',
      connection: {
        id: writeId(3),
        accountName: 'kestrel-robotics',
        signedOutAt: null,
        signInEndsAt: null,
      },
    }),
    createSignedOut({ platform: 'slack' }),
    createAccount({
      platform: 'calendly',
      meetingsOf: 'organization',
      connection: {
        id: writeId(5),
        accountName: 'Ines Falk',
        signedOutAt: null,
        signInEndsAt: null,
      },
    }),
  ],
  sites: [{ id: writeId(4), domain: 'kestrel.example', lastVisitAt: '2026-12-28T11:58:00Z' }],
  uses: [
    createUse('linkedin', 'audience', 'Freight buyers', 11),
    createUse('linkedin', 'audience', 'Food producers', 12),
    createUse('hubspot', 'workflow', 'Weekly handover to sales', 13),
    createUse('hubspot', 'signal', 'مشاهدة الأسعار', 14),
    createUse('slack', 'workflow', 'Weekly handover to sales', 13),
    createUse('slack', 'signal', 'Pricing page', 15),
    createUse('webhook', 'signal', 'Pricing page', 15),
    createUse('calendly', 'signal', 'Books a meeting', 16),
  ],
  activity: [
    { integration: 'hubspot', sent: 1104, failed: 6, lastSentAt: '2026-12-28T11:56:00Z' },
    { integration: 'calendly', sent: 12, failed: 0, lastSentAt: '2026-12-28T11:20:00Z' },
    { integration: 'webhook', sent: 3, failed: 0, lastSentAt: '2026-12-28T09:00:00Z' },
  ],
  webhook: { setUp: true, addressCount: 2 },
};
