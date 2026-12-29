import { expect, test } from 'vitest';
import { createPlatforms } from './create-platforms.ts';
import { listPlatformsSetUp, readConnectionSettings } from './platform-settings.ts';

const shared = {
  APP_URL: 'https://app.example.com',
  CONNECTION_KEY: Buffer.alloc(32, 1).toString('base64'),
};
const linkedin = { LINKEDIN_CLIENT_ID: 'id', LINKEDIN_CLIENT_SECRET: 'secret' };
const allKeys = {
  ...linkedin,
  META_APP_ID: 'id',
  META_APP_SECRET: 'secret',
  GOOGLE_ADS_CLIENT_ID: 'id',
  GOOGLE_ADS_CLIENT_SECRET: 'secret',
  HUBSPOT_CLIENT_ID: 'id',
  HUBSPOT_CLIENT_SECRET: 'secret',
  SLACK_CLIENT_ID: 'id',
  SLACK_CLIENT_SECRET: 'secret',
  CALENDLY_CLIENT_ID: 'id',
  CALENDLY_CLIENT_SECRET: 'secret',
};

test('sets up nothing without variables', () => {
  const settings = readConnectionSettings({});
  expect(listPlatformsSetUp(settings)).toEqual([]);
  expect(settings.tokenKeys).toBeUndefined();
  const platforms = createPlatforms(settings, { fetch: globalThis.fetch, now: () => new Date() });
  expect(Object.values(platforms)).toEqual(Array.from({ length: 6 }, () => undefined));
});

test('sets up only the platforms with an ID and a secret', () => {
  expect(listPlatformsSetUp(readConnectionSettings({ ...shared, ...linkedin }))).toEqual([
    'linkedin',
  ]);
  expect(listPlatformsSetUp(readConnectionSettings({ ...shared, ...allKeys }))).toEqual([
    'linkedin',
    'meta',
    'google_ads',
    'hubspot',
    'slack',
    'calendly',
  ]);
});

test.each(['APP_URL', 'CONNECTION_KEY'])('sets up nothing without %s', (name) => {
  const settings = readConnectionSettings({ ...shared, ...allKeys, [name]: ' ' });
  expect(listPlatformsSetUp(settings)).toEqual([]);
});

test('uses the real addresses unless others are given', () => {
  const settings = readConnectionSettings({ ...shared, ...allKeys, META_API_URL: '' });
  expect(settings).toMatchObject({
    linkedin: {
      apiVersion: '202611',
      loginUrl: 'https://www.linkedin.com',
      apiUrl: 'https://api.linkedin.com',
    },
    meta: { loginUrl: 'https://www.facebook.com', apiUrl: 'https://graph.facebook.com' },
    google_ads: {
      loginUrl: 'https://accounts.google.com',
      tokenUrl: 'https://oauth2.googleapis.com',
      userUrl: 'https://openidconnect.googleapis.com',
      dataManagerUrl: 'https://datamanager.googleapis.com',
      adsApiUrl: 'https://googleads.googleapis.com',
    },
    hubspot: {
      loginUrl: 'https://app.hubspot.com',
      tokenUrl: 'https://api.hubspot.com',
      apiUrl: 'https://api.hubapi.com',
    },
    slack: { url: 'https://slack.com' },
    calendly: { loginUrl: 'https://auth.calendly.com', apiUrl: 'https://api.calendly.com' },
  });
  const local = readConnectionSettings({
    ...shared,
    ...allKeys,
    SLACK_URL: 'http://127.0.0.1:9/slack',
  });
  expect(local.slack?.url).toBe('http://127.0.0.1:9/slack');
});

test.each([
  [{ LINKEDIN_CLIENT_ID: 'id' }, 'LINKEDIN_CLIENT_SECRET'],
  [{ META_APP_SECRET: 'secret' }, 'META_APP_ID'],
  [{ GOOGLE_ADS_CLIENT_ID: 'id' }, 'GOOGLE_ADS_CLIENT_SECRET'],
  [{ HUBSPOT_CLIENT_ID: 'id' }, 'HUBSPOT_CLIENT_SECRET'],
  [{ SLACK_CLIENT_SECRET: 'secret' }, 'SLACK_CLIENT_ID'],
  [{ CALENDLY_CLIENT_ID: 'id' }, 'CALENDLY_CLIENT_SECRET'],
  [{ CONNECTION_KEY_PREVIOUS: shared.CONNECTION_KEY }, 'CONNECTION_KEY'],
])('names the missing half of %j', (environment, missing) => {
  expect(() => readConnectionSettings(environment)).toThrow(`at ${missing}`);
});

test.each([
  { APP_URL: 'http://app.example.com' },
  { SLACK_URL: 'http://slack.com' },
  { CALENDLY_API_URL: 'http://api.calendly.com' },
  { META_API_URL: 'ftp://localhost' },
  { GOOGLE_TOKEN_URL: 'localhost' },
  { CONNECTION_KEY: 'too short' },
  { LINKEDIN_API_VERSION: 'latest' },
])('refuses %j', (environment) => {
  const [name = ''] = Object.keys(environment);
  expect(() => readConnectionSettings(environment)).toThrow(`at ${name}`);
});

test('never repeats a value that is not valid', () => {
  const read = () => readConnectionSettings({ CONNECTION_KEY: 'my-secret-key' });
  expect(read).toThrow(expect.not.stringContaining('my-secret-key'));
});
