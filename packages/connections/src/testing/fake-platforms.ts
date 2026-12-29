import { adPlatforms, platforms } from '@swift-wing/shared';
import type { AdPlatformName, PlatformName } from '../platform-error.ts';
import { createFakeAudiences } from './fake-audiences.ts';
import type { FakeAccount, FakeResult } from './fake-audiences.ts';
import { createFakeCalendly } from './fake-calendly.ts';
import { createFakeGoogleAds } from './fake-google-ads.ts';
import { buildPlatformUrl, startFakeServer } from './fake-http.ts';
import type { Interruption } from './fake-http.ts';
import { createFakeHubspot } from './fake-hubspot.ts';
import { createFakeHubspotRecords } from './fake-hubspot-records.ts';
import type { FakeContact, FakeContactRules } from './fake-hubspot.ts';
import { createFakeLinkedin } from './fake-linkedin.ts';
import { createFakeMeta } from './fake-meta.ts';
import { createFakeSignIns } from './fake-sign-ins.ts';
import type { FakeSignIn, FakeTokenRules } from './fake-sign-ins.ts';
import { createFakeSlack } from './fake-slack.ts';
import type { FakeChannel, FakeMessage } from './fake-slack.ts';

export { approveSignIn } from './approve-sign-in.ts';
export { connectAccount } from './connect-account.ts';
export type { FakeBooking, FakeSubscription } from './fake-calendly.ts';
export type { FakeAccount, FakeAudience, FakeResult } from './fake-audiences.ts';
export type { FakeAnswer, FakeRequest, Interruption } from './fake-http.ts';
export type { FakeContact, FakeContactProperty, FakeContactRules } from './fake-hubspot.ts';
export type { FakeCompany, FakeContactLink } from './fake-hubspot-records.ts';
export type { FakeSignIn, FakeTokenRules } from './fake-sign-ins.ts';
export type { FakeChannel, FakeMessage } from './fake-slack.ts';

export type FakePlatforms = Awaited<ReturnType<typeof startFakePlatforms>>;

const daySeconds = 24 * 60 * 60;

const defaultTokenRules: Record<PlatformName, FakeTokenRules> = {
  linkedin: {
    accessTokenSeconds: 60 * daySeconds,
    refreshTokenSeconds: 365 * daySeconds,
    hasRefreshToken: false,
    isRefreshTokenSingleUse: false,
  },
  meta: {
    accessTokenSeconds: 60 * daySeconds,
    refreshTokenSeconds: undefined,
    hasRefreshToken: false,
    isRefreshTokenSingleUse: false,
  },
  google_ads: {
    accessTokenSeconds: 3599,
    refreshTokenSeconds: undefined,
    hasRefreshToken: true,
    isRefreshTokenSingleUse: false,
  },
  hubspot: {
    accessTokenSeconds: 1800,
    refreshTokenSeconds: undefined,
    hasRefreshToken: true,
    isRefreshTokenSingleUse: false,
  },
  slack: {
    accessTokenSeconds: undefined,
    refreshTokenSeconds: undefined,
    hasRefreshToken: false,
    isRefreshTokenSingleUse: true,
  },
  calendly: {
    accessTokenSeconds: 7200,
    refreshTokenSeconds: undefined,
    hasRefreshToken: true,
    isRefreshTokenSingleUse: true,
  },
};

const places: Record<PlatformName, { id: string; name: string }> = {
  linkedin: { id: '0', name: '' },
  meta: { id: '0', name: '' },
  google_ads: { id: '0', name: '' },
  hubspot: { id: '47220915', name: 'kestrel-robotics.com' },
  slack: { id: 'T0KESTREL', name: 'Kestrel Robotics' },
  calendly: { id: '7301', name: 'Ines Falk' },
};

function createDefaultAccounts(): Record<AdPlatformName, readonly FakeAccount[]> {
  return {
    linkedin: [
      { id: '508211946', name: 'Kestrel Robotics EMEA', currency: 'EUR', state: 'open' },
      { id: '508377102', name: 'Kestrel Robotics North America', currency: 'USD', state: 'open' },
    ],
    meta: [{ id: '20411873', name: 'Kestrel Robotics', currency: 'EUR', state: 'open' }],
    google_ads: [{ id: '4417820936', name: 'Kestrel Robotics', currency: 'EUR', state: 'open' }],
  };
}

function createDefaultContactRules(): FakeContactRules {
  return {
    properties: [
      { name: 'email', label: 'Email' },
      { name: 'firstname', label: 'First name' },
      { name: 'lastname', label: 'Last name' },
      { name: 'company', label: 'Company name' },
      { name: 'jobtitle', label: 'Job title' },
      { name: 'phone', label: 'Phone number' },
      { name: 'country', label: 'Country/Region' },
      { name: 'createdate', label: 'Create date', isReadOnly: true },
      { name: 'hs_object_id', label: 'Record ID', isHidden: true },
    ],
    requiredProperties: [],
    refusedValues: {},
  };
}

function mapPlatforms<Value>(
  create: (platform: PlatformName) => Value,
): Record<PlatformName, Value> {
  return {
    linkedin: create('linkedin'),
    meta: create('meta'),
    google_ads: create('google_ads'),
    hubspot: create('hubspot'),
    slack: create('slack'),
    calendly: create('calendly'),
  };
}

function createEnvironment(serverUrl: string) {
  const urls = mapPlatforms((platform) => buildPlatformUrl(serverUrl, platform));
  return {
    LINKEDIN_CLIENT_ID: 'fake-linkedin-id',
    LINKEDIN_CLIENT_SECRET: 'fake-linkedin-secret',
    LINKEDIN_LOGIN_URL: urls.linkedin,
    LINKEDIN_API_URL: urls.linkedin,
    META_APP_ID: 'fake-meta-id',
    META_APP_SECRET: 'fake-meta-secret',
    META_LOGIN_URL: urls.meta,
    META_API_URL: urls.meta,
    GOOGLE_ADS_CLIENT_ID: 'fake-google_ads-id',
    GOOGLE_ADS_CLIENT_SECRET: 'fake-google_ads-secret',
    GOOGLE_LOGIN_URL: urls.google_ads,
    GOOGLE_TOKEN_URL: urls.google_ads,
    GOOGLE_USER_URL: urls.google_ads,
    GOOGLE_DATA_MANAGER_URL: urls.google_ads,
    GOOGLE_ADS_API_URL: urls.google_ads,
    HUBSPOT_CLIENT_ID: 'fake-hubspot-id',
    HUBSPOT_CLIENT_SECRET: 'fake-hubspot-secret',
    HUBSPOT_LOGIN_URL: urls.hubspot,
    HUBSPOT_TOKEN_URL: urls.hubspot,
    HUBSPOT_API_URL: urls.hubspot,
    SLACK_CLIENT_ID: 'fake-slack-id',
    SLACK_CLIENT_SECRET: 'fake-slack-secret',
    SLACK_URL: urls.slack,
    CALENDLY_CLIENT_ID: 'fake-calendly-id',
    CALENDLY_CLIENT_SECRET: 'fake-calendly-secret',
    CALENDLY_LOGIN_URL: urls.calendly,
    CALENDLY_API_URL: urls.calendly,
  };
}

export async function startFakePlatforms({
  port = 0,
  now = () => new Date(),
}: { port?: number; now?: () => Date } = {}) {
  const signInRules = mapPlatforms((platform): FakeSignIn => ({
    person: { id: '7301', name: 'Ines Falk', email: 'ines@kestrelrobotics.com' },
    place: places[platform],
    outcome: 'approved',
    withheldScopes: [],
  }));
  const tokenRules = mapPlatforms((platform) => ({ ...defaultTokenRules[platform] }));
  const signIns = mapPlatforms((platform) =>
    createFakeSignIns({
      platform,
      keys: { clientId: `fake-${platform}-id`, clientSecret: `fake-${platform}-secret` },
      signIn: signInRules[platform],
      rules: tokenRules[platform],
      now,
    }),
  );
  const defaultAccounts = createDefaultAccounts();
  const accounts = {
    linkedin: { list: defaultAccounts.linkedin },
    meta: { list: defaultAccounts.meta },
    google_ads: { list: defaultAccounts.google_ads },
  };
  const audiences = {
    linkedin: createFakeAudiences({ firstId: 10_804 }),
    meta: createFakeAudiences({ firstId: 23_842_601 }),
    google_ads: createFakeAudiences({ firstId: 7_104_220 }),
  };
  const contactRules = createDefaultContactRules();
  const contacts = new Map<string, FakeContact>();
  const records = createFakeHubspotRecords(contacts);
  const channels: { list: readonly FakeChannel[] } = {
    list: [
      { id: 'C0SALES', name: 'sales', isPrivate: false },
      { id: 'C0LEADS', name: 'new-leads', isPrivate: true },
    ],
  };
  const messages: FakeMessage[] = [];
  const calendly = createFakeCalendly({ signIns: signIns.calendly, now });

  function contextOf(platform: AdPlatformName) {
    return {
      signIns: signIns[platform],
      audiences: audiences[platform],
      accounts: accounts[platform],
      now,
    };
  }

  const server = await startFakeServer({
    port,
    routes: {
      linkedin: createFakeLinkedin(contextOf('linkedin')),
      meta: createFakeMeta(contextOf('meta')),
      google_ads: createFakeGoogleAds(contextOf('google_ads')),
      hubspot: createFakeHubspot({
        ...{ signIns: signIns.hubspot, contacts, records },
        rules: contactRules,
      }),
      slack: createFakeSlack({ signIns: signIns.slack, channels, messages }),
      calendly: calendly.routes,
    },
  });

  return {
    url: server.url,
    environment: createEnvironment(server.url),
    requests: server.requests,
    interrupt: (interruption: Interruption) => {
      server.interrupt(interruption);
    },
    clearInterruptions: server.clearInterruptions,
    stop: server.stop,

    changeSignIn: (platform: PlatformName, change: Partial<FakeSignIn>) => {
      for (const name of platforms.filter((known) => known === platform)) {
        Object.assign(signInRules[name], change);
      }
    },
    changeTokens: (platform: PlatformName, change: Partial<FakeTokenRules>) => {
      for (const name of platforms.filter((known) => known === platform)) {
        Object.assign(tokenRules[name], change);
      }
    },
    endAccessTokens: (platform: PlatformName) => {
      signIns[platform].endAccessTokens();
    },
    signOut: (platform: PlatformName) => {
      signIns[platform].revoke(() => true);
    },
    countSignedIn: (platform: PlatformName) =>
      signIns[platform].grants.filter(({ isRevoked }) => !isRevoked).length,
    listSecrets: () => platforms.flatMap((platform) => signIns[platform].secrets),

    setAccounts: (platform: AdPlatformName, list: readonly FakeAccount[]) => {
      accounts[platform].list = list;
    },
    listAudiences: (platform: AdPlatformName) => audiences[platform].list(),
    setResult: (platform: AdPlatformName, audienceId: string, result: FakeResult) => {
      audiences[platform].setResult(audienceId, result);
    },
    setMatchRate: (rate: number | undefined) => {
      for (const platform of adPlatforms) audiences[platform].setMatchRate(rate);
    },
    setInUse: (platform: AdPlatformName, audienceId: string, isInUse: boolean) => {
      audiences[platform].setInUse(audienceId, isInUse);
    },
    deleteAudience: (platform: AdPlatformName, audienceId: string) => {
      audiences[platform].delete(audienceId);
    },

    calendly: calendly.controls,
    contacts,
    companies: records.companies,
    contactLinks: records.links,
    refusedHubspotKeys: records.refusedKeys,
    changeContactRules: (change: Partial<FakeContactRules>) => {
      Object.assign(contactRules, change);
    },
    messages,
    setChannels: (list: readonly FakeChannel[]) => {
      channels.list = list;
    },
  };
}
