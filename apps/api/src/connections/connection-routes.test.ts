import { randomUUID } from 'node:crypto';
import {
  chosenAccountSchema,
  completedSignInSchema,
  connectionsSchema,
  signInAccountsSchema,
  platforms,
  startedSignInSchema,
} from '@swift-wing/shared';
import type { Platform } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace } from '../../tests/open-ads-api.ts';

const { access, approveSignIn, clock, fake, logLines, openWorkspace, query, signals } =
  await openAdsApi();

type Send = AdsWorkspace['send'];
const minuteMs = 60_000;
const returnTo = '/ads';
const complete = '/connections/sign-ins/complete';
const expired = { error: 'This sign-in has expired. Try again.' };

async function start(send: Send, platform: Platform) {
  const response = await send('POST', `/connections/${platform}/sign-ins`, { returnTo });
  expect(response.status).toBe(201);
  return startedSignInSchema.parse(response.body);
}

async function approve(send: Send, platform: Platform) {
  const { url } = await start(send, platform);
  return { platform, ...(await approveSignIn(url)) };
}

async function signIn(send: Send, platform: Platform) {
  const response = await send('POST', complete, await approve(send, platform));
  expect(response.status).toBe(200);
  return completedSignInSchema.parse(response.body);
}

async function listAccounts(send: Send, signInId: string) {
  const { body } = await send('GET', `/connections/sign-ins/${signInId}/accounts`);
  return signInAccountsSchema.parse(body);
}

function choose(send: Send, signInId: string, accountId: string) {
  return send('POST', `/connections/sign-ins/${signInId}/account`, { accountId });
}

async function readPlatform(send: Send, platform: Platform) {
  const { platforms } = connectionsSchema.parse((await send('GET', '/connections')).body);
  return platforms.find((connection) => connection.platform === platform);
}

function countExchanges() {
  return fake.requests.filter(({ path }) => /accessToken|access_token|(?:\/token$)/.test(path))
    .length;
}

test.each([
  ['linkedin', '508211946'],
  ['meta', '20411873'],
  ['google_ads', '4417820936'],
] as const)('connects %s after an account was chosen', async (platform, accountId) => {
  const { send } = await openWorkspace();

  const { outcome, signInId, returnTo: address } = await signIn(send, platform);
  expect({ outcome, address }).toEqual({ outcome: 'choose_account', address: returnTo });
  expect(await readPlatform(send, platform)).toMatchObject({ state: 'not_connected' });
  const { accounts, personName, replacesAccount } = await listAccounts(send, signInId);
  expect(accounts[0]).toMatchObject({ id: accountId, unusable: null });
  expect({ personName, replacesAccount }).toEqual({
    personName: 'Ines Falk',
    replacesAccount: null,
  });
  const chosen = await choose(send, signInId, accountId);

  expect(chosen.status).toBe(201);
  const { connectionId } = chosenAccountSchema.parse(chosen.body);
  expect(await readPlatform(send, platform)).toMatchObject({
    state: 'connected',
    connection: { id: connectionId, accountName: accounts[0]?.name },
  });
  const [record] = await query(
    'select status, access_token, refresh_token from connection_sign_ins where id = $1',
    [signInId],
  );
  expect(record).toEqual({ status: 'finished', access_token: null, refresh_token: null });
});

test.each(['hubspot', 'slack', 'calendly'] as const)(
  'connects %s without a choice',
  async (platform) => {
    const { send } = await openWorkspace();

    expect(await signIn(send, platform)).toMatchObject({ outcome: 'connected' });

    expect(await readPlatform(send, platform)).toMatchObject({ state: 'connected' });
  },
);

test('only Google and Calendly get a challenge, and their exchange the verifier', async () => {
  const { send } = await openWorkspace();
  for (const platform of platforms) {
    const { url } = await start(send, platform);
    const { searchParams } = new URL(url);
    expect(searchParams.has('code_challenge')).toBe(
      platform === 'google_ads' || platform === 'calendly',
    );
    expect(searchParams.get('redirect_uri')).toBe(
      `http://localhost:5173/connect/${platform}/callback`,
    );
  }
  for (const platform of ['google_ads', 'calendly']) {
    const [stored] = await query<{ code_verifier: string }>(
      'select code_verifier from connection_sign_ins where platform = $1 and code_verifier is not null',
      [platform],
    );
    expect(stored?.code_verifier).toMatch(/^v1\./);
  }
});

test('a state works once', async () => {
  const { send } = await openWorkspace();
  const callback = await approve(send, 'slack');

  expect((await send('POST', complete, callback)).status).toBe(200);
  const again = await send('POST', complete, callback);

  expect(again.status).toBe(410);
  expect(again.body).toMatchObject(expired);
  expect(await readPlatform(send, 'slack')).toMatchObject({ state: 'connected' });
});

test('a wrong or old state never leads to a request for a token', async () => {
  const { send } = await openWorkspace();
  const callback = await approve(send, 'linkedin');
  fake.requests.length = 0;

  const wrong = await send('POST', complete, { ...callback, state: 'something-else' });
  const other = await send('POST', complete, { ...callback, platform: 'meta' });
  clock.aheadMs = 11 * minuteMs;
  const old = await send('POST', complete, callback);

  expect([wrong.status, other.status, old.status]).toEqual([410, 410, 410]);
  expect(countExchanges()).toBe(0);
});

test('another person or another workspace cannot finish a sign-in', async () => {
  const { clerkOrganizationId, openPerson } = await openWorkspace();
  const other = await openWorkspace();
  const ines = openPerson('user_ines');
  const callback = await approve(ines, 'linkedin');
  fake.requests.length = 0;

  const byAnother = await openPerson('user_ada')('POST', complete, callback);
  const elsewhere = await other.openPerson('user_ines')('POST', complete, callback);

  for (const { status, body } of [byAnother, elsewhere]) {
    expect(status).toBe(403);
    expect(body).toMatchObject({
      error: 'You switched workspace while signing in. Switch back and try again.',
    });
  }
  expect(countExchanges()).toBe(0);
  const back = await openWorkspace(clerkOrganizationId);
  expect((await back.openPerson('user_ines')('POST', complete, callback)).status).toBe(200);
});

test('pressing Cancel at the platform is not an error', async () => {
  const { send } = await openWorkspace();
  fake.changeSignIn('meta', { outcome: 'cancelled' });
  const callback = await approve(send, 'meta');
  fake.changeSignIn('meta', { outcome: 'approved' });

  const { status, body } = await send('POST', complete, callback);

  expect(status).toBe(200);
  expect(body).toMatchObject({ outcome: 'cancelled', returnTo });
});

test('a permission that was left out is refused and given back', async () => {
  const { send } = await openWorkspace();
  fake.changeSignIn('meta', { withheldScopes: ['ads_management'] });
  const callback = await approve(send, 'meta');
  fake.changeSignIn('meta', { withheldScopes: [] });

  const { status, body } = await send('POST', complete, callback);

  expect(status).toBe(422);
  expect(body).toEqual({
    error:
      "Meta didn't give Swiftwing permission to manage audiences. Try again and allow everything it asks for.",
    code: 'permission_missing',
    returnTo,
  });
  expect(await readPlatform(send, 'meta')).toMatchObject({ state: 'not_connected' });
});

test('a HubSpot that may not read companies stays connected and asks for another sign-in', async () => {
  const { send } = await openWorkspace();
  fake.changeSignIn('hubspot', { withheldScopes: ['crm.objects.companies.read'] });

  expect(await signIn(send, 'hubspot')).toMatchObject({ outcome: 'connected' });
  expect(await readPlatform(send, 'hubspot')).toMatchObject({
    state: 'connected',
    needsSignIn: true,
  });

  fake.changeSignIn('hubspot', { withheldScopes: [] });
  expect(await signIn(send, 'hubspot')).toMatchObject({ outcome: 'connected' });
  expect(await readPlatform(send, 'hubspot')).toMatchObject({
    state: 'connected',
    needsSignIn: false,
  });
});

test('Calendly says whose meetings it tells about', async () => {
  const { send } = await openWorkspace();
  await signIn(send, 'calendly');
  const connected = await readPlatform(send, 'calendly');
  expect(connected).toMatchObject({ meetingsOf: null });
  for (const reads of ['organization', 'user']) {
    await query(
      `insert into calendly_subscriptions
         (workspace_id, connection_id, signing_key, external_id, reads, heard_until, next_check_at)
       select workspace_id, id, 'sealed', 'one', $2::calendly_reads, now(), now()
       from connections where id = $1
       on conflict (connection_id) do update set reads = excluded.reads`,
      [connected?.connection?.id, reads],
    );
    expect(await readPlatform(send, 'calendly')).toMatchObject({ meetingsOf: reads });
  }
  expect(await readPlatform(send, 'hubspot')).toMatchObject({ meetingsOf: null });
});

test('a platform that fails is named, and nothing is connected', async () => {
  const { send } = await openWorkspace();
  const callback = await approve(send, 'linkedin');
  fake.interrupt({
    platform: 'linkedin',
    path: /accessToken/,
    times: 10,
    answer: { status: 503 },
  });

  const { status, body } = await send('POST', complete, callback);

  expect(status).toBe(502);
  expect(body).toMatchObject({ error: "LinkedIn didn't answer. Try again.", returnTo });
  expect(countExchanges()).toBe(1);
  const refused = await send('POST', complete, { ...callback, error: 'server_error' });
  expect(refused.status).toBe(410);
});

test('signing in again keeps the account without another choice', async () => {
  const { connect, send } = await openWorkspace();
  const connectionId = await connect('linkedin');
  await query("update connections set status = 'signed_out', signed_out_at = now() where id = $1", [
    connectionId,
  ]);
  expect(await readPlatform(send, 'linkedin')).toMatchObject({ state: 'signed_out' });

  expect(await signIn(send, 'linkedin')).toMatchObject({ outcome: 'connected' });

  expect(await readPlatform(send, 'linkedin')).toMatchObject({
    state: 'connected',
    connection: { id: connectionId, signedOutAt: null },
  });
});

test('somebody who cannot open the account chooses another one', async () => {
  const { connect, send } = await openWorkspace();
  await connect('google_ads');
  fake.setAccounts('google_ads', [
    { id: '9000000001', name: 'Trial', currency: 'EUR', state: 'test' },
    { id: '9000000002', name: 'Harbor Freight', currency: 'USD', state: 'open' },
  ]);

  const { outcome, signInId } = await signIn(send, 'google_ads');
  const { accounts, replacesAccount } = await listAccounts(send, signInId);
  const trial = await choose(send, signInId, '9000000001');
  const missing = await choose(send, signInId, '4417820936');
  const open = await choose(send, signInId, '9000000002');
  fake.setAccounts('google_ads', [
    { id: '4417820936', name: 'Kestrel Robotics', currency: 'EUR', state: 'open' },
  ]);

  expect(outcome).toBe('choose_account');
  expect(replacesAccount).toEqual({
    id: '4417820936',
    name: 'Kestrel Robotics',
    audienceCount: 0,
    stayingCount: 0,
    leavingCount: 0,
  });
  expect(accounts.at(-1)).toMatchObject({ id: '9000000001', unusable: 'test' });
  expect([trial.status, missing.status, open.status]).toEqual([409, 409, 201]);
  expect(trial.body).toMatchObject({ error: "This account can't be used." });
  expect(await readPlatform(send, 'google_ads')).toMatchObject({
    connection: { accountName: 'Harbor Freight' },
  });
});

test('pressing Connect ten times saves one account', async () => {
  const { send, workspaceId } = await openWorkspace();
  const { signInId } = await signIn(send, 'linkedin');

  const answers = await Promise.all(
    Array.from({ length: 10 }, () => choose(send, signInId, '508211946')),
  );

  expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 201));
  const connections = answers.map(({ body }) => chosenAccountSchema.parse(body).connectionId);
  expect(new Set(connections).size).toBe(1);
  expect(
    await query('select id from connections where workspace_id = $1', [workspaceId]),
  ).toHaveLength(1);
  expect((await choose(send, signInId, '508377102')).status).toBe(410);
});

test('the choice belongs to the person who signed in, and ends after 30 minutes', async () => {
  const { openPerson } = await openWorkspace();
  const other = await openWorkspace();
  const ines = openPerson('user_ines');
  const { signInId } = await signIn(ines, 'linkedin');
  const url = `/connections/sign-ins/${signInId}/accounts`;

  expect((await openPerson('user_ada')('GET', url)).status).toBe(404);
  expect((await other.openPerson('user_ines')('GET', url)).status).toBe(404);
  expect((await ines('GET', '/connections/sign-ins/unknown/accounts')).status).toBe(404);
  clock.aheadMs = 31 * minuteMs;
  const late = await ines('GET', url);

  expect(late.status).toBe(410);
  expect(late.body).toMatchObject(expired);
  expect((await choose(ines, signInId, '508211946')).status).toBe(410);
});

test('an account list the platform does not give is tried again later', async () => {
  const { send } = await openWorkspace();
  const { signInId } = await signIn(send, 'meta');
  fake.interrupt({ platform: 'meta', path: /adaccounts/, times: 1, answer: { status: 503 } });

  const failed = await send('GET', `/connections/sign-ins/${signInId}/accounts`);

  expect(failed.status).toBe(502);
  expect(failed.body).toMatchObject({ error: "Meta didn't answer. Try again." });
  expect((await listAccounts(send, signInId)).accounts).toHaveLength(1);
});

test('cancelling the choice gives the sign-in back, also when pressed twice', async () => {
  const { send } = await openWorkspace();
  const { signInId } = await signIn(send, 'meta');
  await query(
    "update connections set status = 'closed', access_token = null, refresh_token = null",
  );
  await query(
    "update connection_sign_ins set status = 'failed', access_token = null where id <> $1",
    [signInId],
  );
  const cancel = () => send('POST', `/connections/sign-ins/${signInId}/cancel`);

  expect([(await cancel()).status, (await cancel()).status]).toEqual([204, 204]);

  expect(fake.countSignedIn('meta')).toBe(0);
  expect((await send('POST', `/connections/sign-ins/${randomUUID()}/cancel`)).status).toBe(204);
  const [record] = await query(
    'select status, access_token from connection_sign_ins where id = $1',
    [signInId],
  );
  expect(record).toEqual({ status: 'failed', access_token: null });
});

test('disconnecting works at once, is safe to repeat and stays within the workspace', async () => {
  const { connect, send } = await openWorkspace();
  const other = await openWorkspace();
  const connectionId = await connect('slack');
  const url = `/connections/${connectionId}/disconnect`;

  expect((await other.send('POST', url)).status).toBe(404);
  expect(await readPlatform(send, 'slack')).toMatchObject({ state: 'connected' });
  expect((await send('POST', url)).status).toBe(204);
  expect((await send('POST', url)).status).toBe(204);

  expect(new Set(signals)).toEqual(new Set([`connection-close-${connectionId}`]));
  expect(await readPlatform(send, 'slack')).toMatchObject({
    state: 'not_connected',
    connection: null,
  });
  await expect(access.withAccessToken(connectionId, () => Promise.resolve())).rejects.toThrow(
    'signed_out',
  );
});

test.each(platforms)('only an admin disconnects %s', async (platform) => {
  const { connect, send, sendAsMember } = await openWorkspace();
  const url = `/connections/${await connect(platform)}/disconnect`;

  const refused = await sendAsMember('POST', url);

  expect([refused.status, refused.body]).toEqual([
    403,
    { error: 'Only an admin of this workspace can do this.', code: 'admin_only' },
  ]);
  expect(signals).toEqual([]);
  expect(await readPlatform(sendAsMember, platform)).toMatchObject({ state: 'connected' });
  expect((await send('POST', url)).status).toBe(204);
  expect(await readPlatform(send, platform)).toMatchObject({ state: 'not_connected' });
});

test('a member connects an account and signs in to it again', async () => {
  const { sendAsMember } = await openWorkspace();
  expect(await signIn(sendAsMember, 'slack')).toMatchObject({ outcome: 'connected' });
  const { signInId } = await signIn(sendAsMember, 'linkedin');
  expect((await choose(sendAsMember, signInId, '508211946')).status).toBe(201);
  await query("update connections set status = 'signed_out', signed_out_at = now()");

  for (const platform of ['slack', 'linkedin'] as const) {
    expect(await signIn(sendAsMember, platform)).toMatchObject({ outcome: 'connected' });
    expect(await readPlatform(sendAsMember, platform)).toMatchObject({ state: 'connected' });
  }
});

const adminOnly = {
  error: 'Only an admin of this workspace can connect another account instead.',
  code: 'admin_only',
};

test('a member cannot put another ad account in place of the connected one', async () => {
  const { connect, send, sendAsMember } = await openWorkspace();
  await connect('google_ads');
  const late = await signIn(send, 'google_ads');
  expect(late.outcome).toBe('connected');
  fake.setAccounts('google_ads', [
    { id: '9000000002', name: 'Harbor Freight', currency: 'USD', state: 'open' },
  ]);

  const refused = await sendAsMember('POST', complete, await approve(sendAsMember, 'google_ads'));
  const byAdmin = await signIn(send, 'google_ads');
  const kept = await readPlatform(send, 'google_ads');
  const changed = await choose(send, byAdmin.signInId, '9000000002');
  fake.setAccounts('google_ads', [
    { id: '4417820936', name: 'Kestrel Robotics', currency: 'EUR', state: 'open' },
  ]);

  expect([refused.status, refused.body]).toEqual([403, { ...adminOnly, returnTo }]);
  expect(kept).toMatchObject({ connection: { accountName: 'Kestrel Robotics' } });
  expect(changed.status).toBe(201);
  expect(await readPlatform(send, 'google_ads')).toMatchObject({
    connection: { accountName: 'Harbor Freight' },
  });
});

test('a member cannot replace an account that was connected while they chose', async () => {
  const { connect, sendAsMember } = await openWorkspace();
  const { accounts, signInId } = await signIn(sendAsMember, 'linkedin').then(async (signedIn) => ({
    ...signedIn,
    ...(await listAccounts(sendAsMember, signedIn.signInId)),
  }));
  const other = accounts.find(({ id, unusable }) => id !== '508211946' && unusable === null);
  await connect('linkedin');

  const refused = await choose(sendAsMember, signInId, other?.id ?? '');

  expect([refused.status, refused.body]).toEqual([403, adminOnly]);
  expect(await readPlatform(sendAsMember, 'linkedin')).toMatchObject({
    connection: { accountName: accounts.find(({ id }) => id === '508211946')?.name },
  });
});

test.each(['hubspot', 'slack', 'calendly'] as const)(
  'a member cannot replace the %s account, and nothing of their sign-in is kept',
  async (platform) => {
    const { connect, send, sendAsMember, workspaceId } = await openWorkspace();
    const connectionId = await connect(platform);
    await query(
      "update connections set external_account_id = 'elsewhere', external_account_name = 'Elsewhere' where id = $1",
      [connectionId],
    );

    const refused = await sendAsMember('POST', complete, await approve(sendAsMember, platform));

    expect([refused.status, refused.body]).toEqual([403, { ...adminOnly, returnTo }]);
    const [record] = await query(
      `select status, access_token from connection_sign_ins
       where workspace_id = $1 order by created_at desc limit 1`,
      [workspaceId],
    );
    expect(record).toEqual({ status: 'failed', access_token: null });
    expect(await readPlatform(send, platform)).toMatchObject({
      state: 'connected',
      connection: { id: connectionId, accountName: 'Elsewhere' },
    });
    expect(await signIn(send, platform)).toMatchObject({ outcome: 'connected' });
    const replaced = await readPlatform(send, platform);
    expect(replaced?.connection?.accountName).not.toBe('Elsewhere');
  },
);

test('a refused sign-in of a member is given back to HubSpot', async () => {
  const { connect, sendAsMember } = await openWorkspace();
  await connect('hubspot');
  await query(
    "update connections set external_account_id = 'elsewhere' where platform = 'hubspot'",
  );
  const callback = await approve(sendAsMember, 'hubspot');
  fake.requests.length = 0;

  expect((await sendAsMember('POST', complete, callback)).status).toBe(403);

  expect(fake.requests.filter(({ path }) => path.endsWith('/revoke'))).toHaveLength(1);
});

test('says in the workspace summary which account signed out', async () => {
  const { connect, send } = await openWorkspace();
  const connectionId = await connect('slack');
  await query("update connections set status = 'signed_out', signed_out_at = now() where id = $1", [
    connectionId,
  ]);

  expect((await send('GET', '/workspace')).body).toMatchObject({
    accountProblem: 'Slack has signed out',
  });
});

test('refuses unknown platforms, foreign return addresses and the 21st sign-in', async () => {
  const { send } = await openWorkspace();
  const url = '/connections/linkedin/sign-ins';

  expect((await send('POST', '/connections/myspace/sign-ins', { returnTo })).status).toBe(400);
  expect((await send('POST', url, { returnTo: 'https://evil.example' })).status).toBe(400);
  expect((await send('POST', url, { returnTo: '//evil.example' })).status).toBe(400);
  for (let count = 0; count < 20; count += 1) {
    await start(send, 'linkedin');
  }
  const refused = await send('POST', url, { returnTo });

  expect(refused.status).toBe(429);
  expect(refused.body).toMatchObject({
    error: 'Too many sign-ins. Try again in a few minutes.',
  });
});

test('no token, code or email of a sign-in is stored or logged as it is', async () => {
  const tables = await query(
    'select (select json_agg(c) from connections c) c, (select json_agg(s) from connection_sign_ins s) s',
  );
  const everything = JSON.stringify(tables) + logLines.join('\n');

  expect(fake.listSecrets().length).toBeGreaterThan(20);
  const kept = [...fake.listSecrets(), 'ines@kestrelrobotics.com'].filter((secret) =>
    everything.includes(secret),
  );
  expect(kept).toEqual([]);
});
