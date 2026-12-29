import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import type { PlatformErrorKind, PlatformName } from './platform-error.ts';
import type { FakeAnswer } from './testing/fake-platforms.ts';
import { startFakeSession } from './testing/start-fake-session.ts';
import type { FakeSession } from './testing/start-fake-session.ts';

let session: FakeSession;

beforeAll(async () => {
  session = await startFakeSession();
});

beforeEach(() => {
  session.fake.clearInterruptions();
});

afterAll(async () => {
  await session.fake.stop();
});

const personPaths: Record<PlatformName, RegExp> = {
  linkedin: /userinfo$/,
  meta: /\/me$/,
  google_ads: /userLists/,
  hubspot: /properties/,
  slack: /auth\.test$/,
  calendly: /users\/me$/,
};

const access = { accountId: '1', loginAccountId: undefined, reference: 'target-1' };

async function call(platform: PlatformName, accessToken = 'any') {
  if (platform === 'google_ads') {
    await session.google_ads.findAudience({ ...access, accessToken });
  } else if (platform === 'hubspot') {
    await session.hubspot.listContactProperties({ accessToken });
  } else {
    await session.platforms[platform].oauth.readPerson({ accessToken });
  }
}

function google(status: number, name: string, metadata = {}): FakeAnswer {
  const details = [{ reason: name, metadata }];
  return { status, body: { error: { code: status, status: name, details } } };
}

function meta(code: number, subcode?: number): FakeAnswer {
  return { status: 400, body: { error: { code, error_subcode: subcode } } };
}

function slack(error: string): FakeAnswer {
  return { status: 200, body: { ok: false, error } };
}

const cases: readonly (readonly [PlatformName, string, FakeAnswer, PlatformErrorKind])[] = [
  ['linkedin', 'HTTP 401', { status: 401 }, 'signed_out'],
  ['linkedin', 'HTTP 403', { status: 403 }, 'no_permission'],
  ['linkedin', 'HTTP 426', { status: 426 }, 'refused'],
  ['meta', 'code 190', meta(190), 'signed_out'],
  ['meta', 'code 190 with a subcode', meta(190, 460), 'signed_out'],
  ['meta', 'code 102', meta(102), 'signed_out'],
  ['meta', 'code 10', meta(10), 'no_permission'],
  ['meta', 'code 200', meta(200), 'no_permission'],
  ['meta', 'code 294', meta(294), 'no_permission'],
  ['meta', 'code 200/1870090', meta(200, 1_870_090), 'terms_not_accepted'],
  ['meta', 'code 200/1870034', meta(200, 1_870_034), 'terms_not_accepted'],
  ['meta', 'code 368', meta(368), 'blocked'],
  ['meta', 'code 100/1713230', meta(100, 1_713_230), 'blocked'],
  ['meta', 'code 4', meta(4), 'rate_limited'],
  ['meta', 'code 17', meta(17), 'rate_limited'],
  ['meta', 'code 613', meta(613), 'rate_limited'],
  ['meta', 'code 80003', meta(80_003), 'rate_limited'],
  ['meta', 'code 1', meta(1), 'temporary'],
  ['meta', 'code 2', meta(2), 'temporary'],
  ['meta', 'code 2650', meta(2650), 'temporary'],
  ['meta', 'code 100', meta(100), 'refused'],
  ['google_ads', 'UNAUTHENTICATED', google(401, 'UNAUTHENTICATED'), 'signed_out'],
  ['google_ads', 'PERMISSION_DENIED', google(403, 'PERMISSION_DENIED'), 'no_permission'],
  ['google_ads', 'RESOURCE_EXHAUSTED', google(429, 'RESOURCE_EXHAUSTED'), 'rate_limited'],
  ['google_ads', 'UNAVAILABLE', google(503, 'UNAVAILABLE'), 'temporary'],
  ['google_ads', 'NOT_ALLOWLISTED', google(400, 'NOT_ALLOWLISTED'), 'not_eligible'],
  [
    'google_ads',
    'ADVERTISER_NOT_ALLOWLISTED_FOR_UPLOADED_DATA',
    google(400, 'ADVERTISER_NOT_ALLOWLISTED_FOR_UPLOADED_DATA'),
    'not_eligible',
  ],
  [
    'google_ads',
    'TERMS_AND_CONDITIONS_NOT_SIGNED',
    google(400, 'TERMS_AND_CONDITIONS_NOT_SIGNED'),
    'terms_not_accepted',
  ],
  ['hubspot', 'HTTP 401', { status: 401 }, 'signed_out'],
  ['hubspot', 'HTTP 403', { status: 403 }, 'no_permission'],
  ['hubspot', 'HTTP 423', { status: 423 }, 'rate_limited'],
  ['hubspot', 'HTTP 477', { status: 477 }, 'rate_limited'],
  ['calendly', 'HTTP 401', { status: 401 }, 'signed_out'],
  ['calendly', 'HTTP 403', { status: 403 }, 'no_permission'],
  ['calendly', 'HTTP 400', { status: 400 }, 'refused'],
  ['slack', 'invalid_auth', slack('invalid_auth'), 'signed_out'],
  ['slack', 'account_inactive', slack('account_inactive'), 'signed_out'],
  ['slack', 'token_revoked', slack('token_revoked'), 'signed_out'],
  ['slack', 'token_expired', slack('token_expired'), 'signed_out'],
  ['slack', 'not_authed', slack('not_authed'), 'signed_out'],
  ['slack', 'missing_scope', slack('missing_scope'), 'no_permission'],
  ['slack', 'ratelimited', slack('ratelimited'), 'rate_limited'],
  ['slack', 'an error it never named', slack('something_new'), 'refused'],
];

test.each(cases)('%s: %s is %s', async (platform, _name, answer, kind) => {
  session.fake.interrupt({ platform, path: personPaths[platform], answer });
  await expect(call(platform)).rejects.toMatchObject({ kind, platform });
});

const platforms = ['linkedin', 'meta', 'google_ads', 'hubspot', 'slack', 'calendly'] as const;

test.each(platforms)('%s: a revoked token is signed out', async (platform) => {
  const { tokens } = await session.signIn(platform);
  session.fake.signOut(platform);
  await expect(call(platform, tokens.accessToken)).rejects.toMatchObject({ kind: 'signed_out' });
});

test.each(platforms)('%s: 429, 503 and lost connections are not signed out', async (platform) => {
  const path = personPaths[platform];
  const headers = { 'retry-after': '17' };
  session.fake.interrupt({ platform, path, answer: { status: 429, headers } });
  await expect(call(platform)).rejects.toMatchObject({
    kind: 'rate_limited',
    retryAfterMs: 17_000,
  });
  session.fake.interrupt({ platform, path, answer: { status: 503 } });
  await expect(call(platform)).rejects.toMatchObject({ kind: 'temporary', httpStatus: 503 });
  session.fake.interrupt({ platform, path, answer: 'connection_lost' });
  await expect(call(platform)).rejects.toMatchObject({
    kind: 'temporary',
    platformCode: 'connection_lost',
  });
  session.fake.interrupt({ platform, path, answer: { status: 302 } });
  await expect(call(platform)).rejects.toMatchObject({ kind: 'temporary' });
  session.fake.interrupt({ platform, path, answer: { status: 200, body: 'hello' } });
  await expect(call(platform)).rejects.toMatchObject({
    kind: 'temporary',
    platformCode: 'unexpected_answer',
  });
});

test.each(['linkedin', 'google_ads', 'hubspot', 'slack', 'calendly'] as const)(
  '%s: only a refused refresh token signs out',
  async (platform) => {
    const { oauth } = session.platforms[platform];
    const refresh = () => oauth.refresh({ refreshToken: 'unknown' });
    await expect(refresh()).rejects.toMatchObject({ kind: 'signed_out', operation: 'refresh' });
    const path = /token$|accessToken$|oauth\.v2\.access$/;
    for (const answer of [{ status: 503 }, 'connection_lost' as const]) {
      session.fake.interrupt({ platform, path, answer });
      await expect(refresh()).rejects.toMatchObject({ kind: 'temporary' });
    }
  },
);

test('HubSpot: a refused token signs out and needs no revoking', async () => {
  const { oauth } = session.hubspot;
  const { tokens, person } = await session.signIn('hubspot');
  const answer = { status: 400, body: { error: 'invalid_grant', status: 'BAD_REFRESH_TOKEN' } };
  session.fake.interrupt({ platform: 'hubspot', path: /introspect$/, answer });
  await expect(oauth.readPerson({ accessToken: tokens.accessToken })).rejects.toMatchObject({
    kind: 'signed_out',
  });
  session.fake.interrupt({ platform: 'hubspot', path: /revoke$/, answer });
  await expect(oauth.revoke?.({ tokens, personId: person.id })).resolves.toBeUndefined();
});

test.each(['linkedin', 'google_ads', 'hubspot', 'slack', 'calendly'] as const)(
  '%s: wrong app keys do not sign anybody out',
  async (platform) => {
    const other = await startFakeSession({
      LINKEDIN_CLIENT_SECRET: 'wrong',
      GOOGLE_ADS_CLIENT_SECRET: 'wrong',
      HUBSPOT_CLIENT_SECRET: 'wrong',
      SLACK_CLIENT_SECRET: 'wrong',
      CALENDLY_CLIENT_SECRET: 'wrong',
    });
    const refresh = other.platforms[platform].oauth.refresh({ refreshToken: 'any' });
    await expect(refresh).rejects.toMatchObject({ kind: 'refused' });
    await other.fake.stop();
  },
);

test('Meta cannot refresh, so its owner signs in again', async () => {
  await expect(session.meta.oauth.refresh({ refreshToken: 'any' })).rejects.toMatchObject({
    kind: 'signed_out',
  });
});

test('Google waits until midnight in California after its daily limit', async () => {
  const quota = { quota_limit: 'IngestionMutateRequestsPerDayPerProject' };
  const path = personPaths.google_ads;
  session.fake.interrupt({
    platform: 'google_ads',
    path,
    answer: google(429, 'RESOURCE_EXHAUSTED', quota),
  });
  await expect(call('google_ads')).rejects.toMatchObject({
    kind: 'rate_limited',
    retryAfterMs: 23 * 60 * 60_000,
  });
});

test('Meta says when an account may go on', async () => {
  const usage = { '123': [{ type: 'custom_audience', estimated_time_to_regain_access: 19 }] };
  session.fake.interrupt({
    platform: 'meta',
    path: personPaths.meta,
    answer: { ...meta(80_003), headers: { 'x-business-use-case-usage': JSON.stringify(usage) } },
  });
  await expect(call('meta')).rejects.toMatchObject({ retryAfterMs: 19 * 60_000 });
});

test('HubSpot waits two seconds for a lock', async () => {
  session.fake.interrupt({
    platform: 'hubspot',
    path: personPaths.hubspot,
    answer: { status: 423 },
  });
  await expect(call('hubspot')).rejects.toMatchObject({ retryAfterMs: 2000 });
});

test('Calendly says in seconds when it goes on', async () => {
  session.fake.interrupt({
    platform: 'calendly',
    path: personPaths.calendly,
    answer: { status: 429, headers: { 'x-ratelimit-reset': '42' } },
  });
  await expect(call('calendly')).rejects.toMatchObject({
    kind: 'rate_limited',
    retryAfterMs: 42_000,
  });
});

test('tells the operator that a LinkedIn version has ended', async () => {
  session.reports.length = 0;
  session.fake.interrupt({
    platform: 'linkedin',
    path: personPaths.linkedin,
    answer: { status: 426 },
  });
  await expect(call('linkedin')).rejects.toMatchObject({ kind: 'refused' });
  expect(session.reports).toEqual([
    {
      platform: 'linkedin',
      operation: 'readPerson',
      event: 'api_version_ended',
      count: undefined,
      platformCode: '202611',
    },
  ]);
});
