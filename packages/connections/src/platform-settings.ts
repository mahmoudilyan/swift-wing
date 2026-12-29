import { parseEnvironment, platforms } from '@swift-wing/shared';
import { z } from 'zod';
import type { PlatformName } from './platform-error.ts';

type AppKeys = { clientId: string; clientSecret: string };

export type LinkedinSettings = AppKeys & {
  apiVersion: string;
  loginUrl: string;
  apiUrl: string;
};
export type MetaSettings = AppKeys & {
  loginConfigId: string | undefined;
  loginUrl: string;
  apiUrl: string;
};
export type GoogleAdsSettings = AppKeys & {
  loginUrl: string;
  tokenUrl: string;
  userUrl: string;
  dataManagerUrl: string;
  adsApiUrl: string;
};
export type HubspotSettings = AppKeys & { loginUrl: string; tokenUrl: string; apiUrl: string };
export type SlackSettings = AppKeys & { url: string };
export type CalendlySettings = AppKeys & { loginUrl: string; apiUrl: string };

export type ConnectionSettings = {
  appUrl: string | undefined;
  tokenKeys: { key: Uint8Array; previousKey: Uint8Array | undefined } | undefined;
  linkedin: LinkedinSettings | undefined;
  meta: MetaSettings | undefined;
  google_ads: GoogleAdsSettings | undefined;
  hubspot: HubspotSettings | undefined;
  slack: SlackSettings | undefined;
  calendly: CalendlySettings | undefined;
};

const localHosts = new Set(['localhost', '127.0.0.1']);

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

const webAddress = z
  .url({ protocol: /^https?$/, error: 'Must be a web address' })
  .refine((value) => {
    const url = URL.parse(value);
    return url?.protocol === 'https:' || localHosts.has(url?.hostname ?? '');
  }, 'Must start with https:// unless it is on localhost or 127.0.0.1');

function address(defaultAddress: string) {
  return optionalText.transform((value) => value ?? defaultAddress).pipe(webAddress);
}

const connectionKey = optionalText.transform((value, context) => {
  if (value === undefined) return undefined;
  const key = Buffer.from(value, 'base64');
  if (key.length === 32) return new Uint8Array(key);
  context.addIssue({ code: 'custom', message: 'Must be 32 bytes in base64' });
  return z.NEVER;
});

const keyPairs = [
  ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'],
  ['META_APP_ID', 'META_APP_SECRET'],
  ['GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET'],
  ['HUBSPOT_CLIENT_ID', 'HUBSPOT_CLIENT_SECRET'],
  ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET'],
  ['CALENDLY_CLIENT_ID', 'CALENDLY_CLIENT_SECRET'],
] as const;

const environmentSchema = z
  .object({
    APP_URL: optionalText.pipe(webAddress.optional()),
    CONNECTION_KEY: connectionKey,
    CONNECTION_KEY_PREVIOUS: connectionKey,
    LINKEDIN_CLIENT_ID: optionalText,
    LINKEDIN_CLIENT_SECRET: optionalText,
    LINKEDIN_API_VERSION: optionalText
      .transform((value) => value ?? '202611')
      .pipe(z.string().regex(/^\d{6}$/, 'Must be a year and a month, like 202611')),
    LINKEDIN_LOGIN_URL: address('https://www.linkedin.com'),
    LINKEDIN_API_URL: address('https://api.linkedin.com'),
    META_APP_ID: optionalText,
    META_APP_SECRET: optionalText,
    META_LOGIN_CONFIG_ID: optionalText,
    META_LOGIN_URL: address('https://www.facebook.com'),
    META_API_URL: address('https://graph.facebook.com'),
    GOOGLE_ADS_CLIENT_ID: optionalText,
    GOOGLE_ADS_CLIENT_SECRET: optionalText,
    GOOGLE_LOGIN_URL: address('https://accounts.google.com'),
    GOOGLE_TOKEN_URL: address('https://oauth2.googleapis.com'),
    GOOGLE_USER_URL: address('https://openidconnect.googleapis.com'),
    GOOGLE_DATA_MANAGER_URL: address('https://datamanager.googleapis.com'),
    GOOGLE_ADS_API_URL: address('https://googleads.googleapis.com'),
    HUBSPOT_CLIENT_ID: optionalText,
    HUBSPOT_CLIENT_SECRET: optionalText,
    HUBSPOT_LOGIN_URL: address('https://app.hubspot.com'),
    HUBSPOT_TOKEN_URL: address('https://api.hubspot.com'),
    HUBSPOT_API_URL: address('https://api.hubapi.com'),
    SLACK_CLIENT_ID: optionalText,
    SLACK_CLIENT_SECRET: optionalText,
    SLACK_URL: address('https://slack.com'),
    CALENDLY_CLIENT_ID: optionalText,
    CALENDLY_CLIENT_SECRET: optionalText,
    CALENDLY_LOGIN_URL: address('https://auth.calendly.com'),
    CALENDLY_API_URL: address('https://api.calendly.com'),
  })
  .superRefine((environment, context) => {
    for (const [first, second] of keyPairs) {
      if ((environment[first] === undefined) === (environment[second] === undefined)) continue;
      const [given, missing] = environment[first] === undefined ? [second, first] : [first, second];
      context.addIssue({
        code: 'custom',
        path: [missing],
        message: `Missing, but ${given} is set`,
      });
    }
    if (environment.CONNECTION_KEY_PREVIOUS && !environment.CONNECTION_KEY) {
      context.addIssue({
        code: 'custom',
        path: ['CONNECTION_KEY'],
        message: 'Missing, but CONNECTION_KEY_PREVIOUS is set',
      });
    }
  });

export function readConnectionSettings(environment: NodeJS.ProcessEnv): ConnectionSettings {
  const values = parseEnvironment(environmentSchema, environment);
  const key = values.CONNECTION_KEY;
  const isReady = key !== undefined && values.APP_URL !== undefined;

  function setUp<Rest>(
    clientId: string | undefined,
    clientSecret: string | undefined,
    rest: Rest,
  ): (AppKeys & Rest) | undefined {
    if (!isReady || clientId === undefined || clientSecret === undefined) return undefined;
    return { clientId, clientSecret, ...rest };
  }

  return {
    appUrl: values.APP_URL,
    tokenKeys: key && { key, previousKey: values.CONNECTION_KEY_PREVIOUS },
    linkedin: setUp(values.LINKEDIN_CLIENT_ID, values.LINKEDIN_CLIENT_SECRET, {
      apiVersion: values.LINKEDIN_API_VERSION,
      loginUrl: values.LINKEDIN_LOGIN_URL,
      apiUrl: values.LINKEDIN_API_URL,
    }),
    meta: setUp(values.META_APP_ID, values.META_APP_SECRET, {
      loginConfigId: values.META_LOGIN_CONFIG_ID,
      loginUrl: values.META_LOGIN_URL,
      apiUrl: values.META_API_URL,
    }),
    google_ads: setUp(values.GOOGLE_ADS_CLIENT_ID, values.GOOGLE_ADS_CLIENT_SECRET, {
      loginUrl: values.GOOGLE_LOGIN_URL,
      tokenUrl: values.GOOGLE_TOKEN_URL,
      userUrl: values.GOOGLE_USER_URL,
      dataManagerUrl: values.GOOGLE_DATA_MANAGER_URL,
      adsApiUrl: values.GOOGLE_ADS_API_URL,
    }),
    hubspot: setUp(values.HUBSPOT_CLIENT_ID, values.HUBSPOT_CLIENT_SECRET, {
      loginUrl: values.HUBSPOT_LOGIN_URL,
      tokenUrl: values.HUBSPOT_TOKEN_URL,
      apiUrl: values.HUBSPOT_API_URL,
    }),
    slack: setUp(values.SLACK_CLIENT_ID, values.SLACK_CLIENT_SECRET, { url: values.SLACK_URL }),
    calendly: setUp(values.CALENDLY_CLIENT_ID, values.CALENDLY_CLIENT_SECRET, {
      loginUrl: values.CALENDLY_LOGIN_URL,
      apiUrl: values.CALENDLY_API_URL,
    }),
  };
}

export function listPlatformsSetUp(settings: ConnectionSettings): readonly PlatformName[] {
  return platforms.filter((name) => settings[name] !== undefined);
}
