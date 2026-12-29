import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { PlatformName } from './platform-error.ts';
import {
  buildRedirectUrl,
  finishSignIn,
  hashState,
  readSignInCallback,
  startSignIn,
} from './sign-in.ts';
import { approveSignIn } from './testing/approve-sign-in.ts';
import { startFakeSession } from './testing/start-fake-session.ts';
import type { FakeSession } from './testing/start-fake-session.ts';

const names = ['linkedin', 'meta', 'google_ads', 'hubspot', 'slack', 'calendly'] as const;
const redirectUrl = 'http://localhost:5173/connect/any/callback';

let session: FakeSession;

beforeAll(async () => {
  session = await startFakeSession();
});

beforeEach(() => {
  session.fake.clearInterruptions();
  for (const name of names) {
    session.fake.changeSignIn(name, { outcome: 'approved', withheldScopes: [] });
  }
});

afterAll(async () => {
  await session.fake.stop();
});

function start(platform: PlatformName) {
  return startSignIn({ oauth: session.platforms[platform].oauth, redirectUrl });
}

test('builds the callback address from the address of the app alone', () => {
  expect(buildRedirectUrl({ appUrl: 'https://app.example.com', platform: 'google_ads' })).toBe(
    'https://app.example.com/connect/google_ads/callback',
  );
});

test.each(names)('%s: sends a new random state and keeps its hash', (platform) => {
  const first = start(platform);
  const second = start(platform);
  expect(first.state).toMatch(/^[\w-]{43}$/);
  expect(first.state).not.toBe(second.state);
  expect(new URL(first.url).searchParams.get('state')).toBe(first.state);
  expect(new URL(first.url).searchParams.get('redirect_uri')).toBe(redirectUrl);
  expect(first.stateHash).toBe(createHash('sha256').update(first.state).digest('hex'));
  expect(first.stateHash).toBe(hashState(first.state));
});

test('only Google and Calendly get a PKCE challenge, and the exchange its verifier', async () => {
  for (const platform of names) {
    const { url, codeVerifier } = start(platform);
    const query = new URL(url).searchParams;
    if (platform !== 'google_ads' && platform !== 'calendly') {
      expect(codeVerifier).toBeUndefined();
      expect(query.has('code_challenge')).toBe(false);
      continue;
    }
    expect(query.get('code_challenge_method')).toBe('S256');
    expect(query.get('code_challenge')).toBe(
      createHash('sha256')
        .update(codeVerifier ?? '')
        .digest('base64url'),
    );
  }
  for (const platform of ['google_ads', 'calendly'] as const) {
    const { url } = start(platform);
    const { code = '' } = await approveSignIn(url);
    const { oauth } = session.platforms[platform];
    await expect(
      finishSignIn({ oauth, code, redirectUrl, codeVerifier: 'another' }),
    ).rejects.toMatchObject({ kind: 'refused', platformCode: 'invalid_grant' });
  }
});

test.each(names)('%s: signs in and reads the person', async (platform) => {
  const { tokens, person } = await session.signIn(platform);
  expect(tokens.accessToken).toMatch(new RegExp(`^${platform}-access-`));
  expect(person.id).toBe('7301');
  expect(person.name ?? '').not.toContain('@');
});

test.each(names)('%s: takes a code once', async (platform) => {
  const { url, codeVerifier } = start(platform);
  const { code = '' } = await approveSignIn(url);
  const { oauth } = session.platforms[platform];
  await finishSignIn({ oauth, code, redirectUrl, codeVerifier });
  await expect(finishSignIn({ oauth, code, redirectUrl, codeVerifier })).rejects.toMatchObject({
    kind: 'refused',
    platform,
    operation: 'exchangeCode',
  });
});

test.each(names)('%s: says which permission was left out', async (platform) => {
  const [scope = ''] = session.platforms[platform].oauth.requiredScopes;
  session.fake.changeSignIn(platform, { withheldScopes: [scope] });
  await expect(session.finish(platform)).resolves.toMatchObject({
    outcome: 'missing_scopes',
    missingScopes: [scope],
  });
});

test.each(names)('%s: tells a cancelled sign-in from a failed one', async (platform) => {
  session.fake.changeSignIn(platform, { outcome: 'cancelled' });
  const { code, error, state } = await approveSignIn(start(platform).url);
  expect(state).toBeTruthy();
  expect(readSignInCallback({ code, error })).toEqual({ outcome: 'cancelled' });
});

test('reads other answers to the callback', () => {
  expect(readSignInCallback({ code: 'abc', error: undefined })).toEqual({
    outcome: 'code',
    code: 'abc',
  });
  expect(readSignInCallback({ code: 'abc', error: 'server_error' })).toEqual({ outcome: 'failed' });
  expect(readSignInCallback({ code: undefined, error: undefined })).toEqual({ outcome: 'failed' });
  expect(readSignInCallback({ code: '', error: '' })).toEqual({ outcome: 'failed' });
});

describe('lifetimes', () => {
  const day = 24 * 60 * 60_000;

  function countFromNow(date: Date | undefined) {
    return date && date.getTime() - session.clock.now().getTime();
  }

  test('LinkedIn signs out with the access token unless it gives a refresh token', async () => {
    const without = await session.signIn('linkedin');
    expect(without.tokens.refreshToken).toBeUndefined();
    expect(countFromNow(without.tokens.accessTokenExpiresAt)).toBe(60 * day);
    expect(countFromNow(without.tokens.signInEndsAt)).toBe(60 * day);

    session.fake.changeTokens('linkedin', { hasRefreshToken: true });
    const { tokens } = await session.signIn('linkedin');
    session.fake.changeTokens('linkedin', { hasRefreshToken: false });
    expect(countFromNow(tokens.signInEndsAt)).toBe(365 * day);

    session.clock.move(59 * day);
    const refreshed = await session.linkedin.oauth.refresh({
      refreshToken: tokens.refreshToken ?? '',
    });
    expect(countFromNow(refreshed.accessTokenExpiresAt)).toBe(60 * day);
    expect(countFromNow(refreshed.signInEndsAt)).toBe(306 * day);
  });

  test('Meta trades the short token for one of 60 days', async () => {
    const { tokens } = await session.signIn('meta');
    expect(countFromNow(tokens.accessTokenExpiresAt)).toBe(60 * day);
    expect(countFromNow(tokens.signInEndsAt)).toBe(60 * day);
  });

  test('Google keeps its refresh token when a refresh gives none', async () => {
    const { tokens } = await session.signIn('google_ads');
    expect(countFromNow(tokens.accessTokenExpiresAt)).toBe(3_599_000);
    expect(tokens.signInEndsAt).toBeUndefined();
    const refreshToken = tokens.refreshToken ?? '';
    const refreshed = await session.google_ads.oauth.refresh({ refreshToken });
    expect(refreshed.refreshToken).toBe(refreshToken);
    expect(refreshed.accessToken).not.toBe(tokens.accessToken);
  });

  test('Calendly gives two hours and refresh tokens for one use', async () => {
    const { tokens } = await session.signIn('calendly');
    expect(countFromNow(tokens.accessTokenExpiresAt)).toBe(2 * 60 * 60_000);
    expect(tokens.signInEndsAt).toBeUndefined();
    const { oauth } = session.calendly;
    const refreshToken = tokens.refreshToken ?? '';
    const refreshed = await oauth.refresh({ refreshToken });
    expect(refreshed.refreshToken).not.toBe(refreshToken);
    await expect(oauth.refresh({ refreshToken })).rejects.toMatchObject({ kind: 'signed_out' });
  });

  test('Slack has no end, or 12 hours and refresh tokens for one use', async () => {
    const { tokens } = await session.signIn('slack');
    expect(tokens).toMatchObject({ refreshToken: undefined, accessTokenExpiresAt: undefined });

    const { oauth } = session.slack;
    session.fake.changeTokens('slack', { hasRefreshToken: true, accessTokenSeconds: 43_200 });
    const rotating = await session.signIn('slack');
    session.fake.changeTokens('slack', { hasRefreshToken: false, accessTokenSeconds: undefined });
    const refreshToken = rotating.tokens.refreshToken ?? '';
    const refreshed = await oauth.refresh({ refreshToken });
    expect(refreshed.refreshToken).not.toBe(refreshToken);
    await expect(oauth.refresh({ refreshToken })).rejects.toMatchObject({ kind: 'signed_out' });
  });
});

test('Meta with a login configuration sends no scope and keeps the endless token', async () => {
  const other = await startFakeSession({ META_LOGIN_CONFIG_ID: '4242' });
  const { oauth } = other.meta;
  const query = new URL(startSignIn({ oauth, redirectUrl }).url).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({
    config_id: '4242',
    response_type: 'code',
    override_default_response_type: 'true',
  });
  expect(query.has('scope')).toBe(false);
  const { tokens } = await other.signIn('meta');
  expect(tokens).toMatchObject({ accessTokenExpiresAt: undefined, signInEndsAt: undefined });
  await other.meta.listAccounts({ accessToken: tokens.accessToken, personId: '7301' });
  expect(other.fake.requests.at(-1)?.query.get('fields')).not.toContain('user_tos_accepted');
  await other.fake.stop();
});

describe('revoking', () => {
  test.each(['meta', 'google_ads', 'hubspot', 'slack', 'calendly'] as const)(
    '%s: gives the grant back, also when it is already gone',
    async (platform) => {
      const { oauth } = session.platforms[platform];
      const { tokens, person } = await session.signIn(platform);
      await oauth.revoke?.({ tokens, personId: person.id });
      await expect(oauth.readPerson({ accessToken: tokens.accessToken })).rejects.toMatchObject({
        kind: 'signed_out',
      });
      await expect(oauth.revoke?.({ tokens, personId: person.id })).resolves.toBeUndefined();
    },
  );

  test('LinkedIn offers no way to revoke', () => {
    expect(session.linkedin.oauth.revoke).toBeUndefined();
  });

  test('reports a platform that does not answer, so it can be tried again', async () => {
    const { tokens, person } = await session.signIn('google_ads');
    session.fake.interrupt({ platform: 'google_ads', path: /revoke/, answer: { status: 503 } });
    const revoke = () => session.google_ads.oauth.revoke?.({ tokens, personId: person.id });
    await expect(revoke()).rejects.toMatchObject({ kind: 'temporary' });
    await expect(revoke()).resolves.toBeUndefined();
  });

  test('Slack renews an ended token to revoke it', async () => {
    session.fake.changeTokens('slack', { hasRefreshToken: true, accessTokenSeconds: 43_200 });
    const { tokens, person } = await session.signIn('slack');
    session.fake.changeTokens('slack', { hasRefreshToken: false, accessTokenSeconds: undefined });
    session.fake.endAccessTokens('slack');
    await session.slack.oauth.revoke?.({ tokens, personId: person.id });
    expect(session.fake.countSignedIn('slack')).toBe(0);
  });
});
