import { randomUUID } from 'node:crypto';
import { platforms } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  claimSignIn,
  claimTokenRefresh,
  countAudiencesOn,
  countStaying,
  countWorkflowsUsing,
  createSignIn,
  endSignIn,
  ensureWorkspace,
  findAccountProblem,
  findAccounts,
  findDestination,
  isGrantShared,
  markSignedOut,
  offerAccounts,
  readConnection,
  saveConnection,
  saveConnectionTokens,
  startClosing,
  wipeConnection,
} from '../src/index.ts';
import type { NewConnection } from '../src/index.ts';
import {
  audienceMembers,
  audienceSyncs,
  audienceTargets,
  connections,
  connectionSignIns,
  notices,
  workflows,
  workflowUses,
  workflowVersions,
} from '../src/schema/index.ts';
import { createAudience } from './audience-fixture.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';
import { createWorkflow, definition } from './workflow-fixture.ts';

const database = await openTestDatabase();
const at = new Date('2026-08-01T10:00:00Z');
const hour = 3_600_000;

function createWorkspace() {
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${randomUUID()}`,
    monthlyAllowanceMicros: null,
  });
}

async function startExchange(workspaceId: string, platform: 'linkedin' | 'slack' = 'linkedin') {
  const stateHash = randomUUID();
  const userId = `user_${randomUUID()}`;
  const signInId = await createSignIn(database, {
    workspaceId,
    userId,
    platform,
    stateHash,
    returnTo: '/ads',
    at,
    expiresAt: new Date(at.getTime() + hour),
    sealVerifier: () => null,
  });
  if (signInId === undefined) throw new Error('The sign-in was refused');
  await claimSignIn(database, { stateHash, platform, workspaceId, userId, at });
  return signInId;
}

function describeConnection(
  values: Pick<NewConnection, 'workspaceId' | 'signInId'> & Partial<NewConnection>,
): NewConnection {
  return {
    platform: 'linkedin',
    account: { id: '5001', name: 'Kestrel Robotics', currency: 'EUR', loginAccountId: undefined },
    person: { id: 'person', name: 'Ada' },
    connectedBy: 'user_1',
    mayReplace: true,
    scopes: ['rw_dmp_segments'],
    accessTokenExpiresAt: undefined,
    signInEndsAt: undefined,
    seal: (id) => ({ accessToken: `sealed for ${id}`, refreshToken: 'refresh' }),
    ...values,
  };
}

async function connect(workspaceId: string, values: Partial<NewConnection> = {}) {
  const platform = values.platform === 'slack' ? 'slack' : 'linkedin';
  const signInId = await startExchange(workspaceId, platform);
  const saved = await saveConnection(
    database,
    describeConnection({ workspaceId, signInId, ...values }),
  );
  if (saved.status !== 'saved') throw new Error(saved.status);
  return saved;
}

function readTarget(targetId: string) {
  return database
    .select()
    .from(audienceTargets)
    .where(eq(audienceTargets.id, targetId))
    .then(takeFirst);
}

test('reports the state of every platform of one workspace', async () => {
  const workspaceId = await createWorkspace();
  const other = await createWorkspace();
  const { connectionId } = await connect(workspaceId);
  await connect(other, { platform: 'slack' });

  const accounts = await findAccounts(database, {
    workspaceId,
    platformsSetUp: ['linkedin', 'slack', 'meta'],
  });

  expect(platforms.map((platform) => [platform, accounts[platform].state])).toEqual([
    ['linkedin', 'connected'],
    ['meta', 'not_connected'],
    ['google_ads', 'not_set_up'],
    ['hubspot', 'not_set_up'],
    ['slack', 'not_connected'],
    ['calendly', 'not_set_up'],
  ]);
  expect(accounts.linkedin).toMatchObject({ connectionId, name: 'Kestrel Robotics' });
  expect(
    await findDestination(database, { workspaceId, platform: 'linkedin', platformsSetUp: [] }),
  ).toMatchObject({ state: 'not_set_up', connectionId: null, name: null });
});

test('gives the lease of a refresh to one caller and releases it with the new tokens', async () => {
  const { connectionId } = await connect(await createWorkspace());

  const claims = await Promise.all(
    Array.from({ length: 20 }, () => claimTokenRefresh(database, { connectionId, forMs: 30_000 })),
  );
  expect(claims.filter(Boolean)).toHaveLength(1);

  const tokens = {
    accessToken: 'new',
    refreshToken: 'newer',
    scopes: ['rw_dmp_segments'],
    accessTokenExpiresAt: at,
    signInEndsAt: undefined,
  };
  expect(await saveConnectionTokens(database, { connectionId, tokenVersion: 1, tokens })).toBe(
    true,
  );
  expect(await saveConnectionTokens(database, { connectionId, tokenVersion: 1, tokens })).toBe(
    false,
  );
  expect(await readConnection(database, connectionId)).toMatchObject({
    accessToken: 'new',
    tokenVersion: 2,
    refreshClaimedUntil: null,
  });
  expect(await claimTokenRefresh(database, { connectionId, forMs: 30_000 })).toBe(true);
});

test('takes over the lease of a caller that died', async () => {
  const { connectionId } = await connect(await createWorkspace());
  expect(await claimTokenRefresh(database, { connectionId, forMs: 0 })).toBe(true);
  expect(await claimTokenRefresh(database, { connectionId, forMs: 30_000 })).toBe(true);
});

test('signs out once and tells people only when something depends on the account', async () => {
  const workspaceId = await createWorkspace();
  const { connectionId } = await connect(workspaceId);
  await createAudience(database, workspaceId);

  const outcomes = await Promise.all(
    Array.from({ length: 5 }, () => markSignedOut(database, { connectionId, tokenVersion: 1, at })),
  );
  expect(outcomes.filter(Boolean)).toHaveLength(1);
  const told = await database.select().from(notices).where(eq(notices.workspaceId, workspaceId));
  expect(told).toHaveLength(1);
  expect(told[0]).toMatchObject({ kind: 'failure', subject: 'LinkedIn signed you out' });
  expect(await findAccountProblem(database, { workspaceId })).toBe('LinkedIn has signed out');

  const unused = await createWorkspace();
  const second = await connect(unused);
  await markSignedOut(database, { connectionId: second.connectionId, tokenVersion: 1, at });
  expect(await database.$count(notices, eq(notices.workspaceId, unused))).toBe(0);
});

test('does not sign out an account whose tokens are newer than the refused ones', async () => {
  const workspaceId = await createWorkspace();
  const { connectionId } = await connect(workspaceId);
  await connect(workspaceId);
  expect(await markSignedOut(database, { connectionId, tokenVersion: 1, at })).toBe(false);
  expect(await findAccountProblem(database, { workspaceId })).toBeNull();
});

test('keeps one live connection when two people finish at once', async () => {
  const workspaceId = await createWorkspace();
  const signIns = await Promise.all([startExchange(workspaceId), startExchange(workspaceId)]);
  const saved = await Promise.all(
    signIns.map((signInId) =>
      saveConnection(database, describeConnection({ workspaceId, signInId })),
    ),
  );
  expect(
    new Set(saved.map((outcome) => outcome.status === 'saved' && outcome.connectionId)).size,
  ).toBe(1);
  expect(await database.$count(connections, eq(connections.workspaceId, workspaceId))).toBe(1);
});

test('uses a sign-in once', async () => {
  const workspaceId = await createWorkspace();
  const signInId = await startExchange(workspaceId);
  const outcomes = await Promise.all(
    Array.from({ length: 5 }, () =>
      saveConnection(database, describeConnection({ workspaceId, signInId })),
    ),
  );
  expect(outcomes.filter(({ status }) => status === 'saved')).toHaveLength(1);
  const { tokenVersion } = takeFirst(
    await database.select().from(connections).where(eq(connections.workspaceId, workspaceId)),
  );
  expect(tokenVersion).toBe(1);
});

test('puts another account in place of a live one only when that is allowed', async () => {
  const workspaceId = await createWorkspace();
  const { connectionId } = await connect(workspaceId);
  const account = { id: '5002', name: 'Harbor', currency: 'USD', loginAccountId: undefined };
  const save = async (values: Partial<NewConnection>) =>
    saveConnection(
      database,
      describeConnection({
        workspaceId,
        signInId: await startExchange(workspaceId),
        mayReplace: false,
        ...values,
      }),
    );

  for (const status of ['connected', 'signed_out'] as const) {
    await database
      .update(connections)
      .set({ status, signedOutAt: status === 'signed_out' ? at : null })
      .where(eq(connections.id, connectionId));
    expect(await save({ account })).toEqual({ status: 'other_account' });
    expect(await readConnection(database, connectionId)).toMatchObject({
      externalAccountId: '5001',
      status,
    });
  }
  expect(await save({})).toMatchObject({ status: 'saved', connectionId });
  expect(await save({ account, mayReplace: true })).toMatchObject({
    status: 'saved',
    connectionId,
  });
  await startClosing(database, { workspaceId, connectionId, at });
  expect(await save({})).toMatchObject({ status: 'saved' });
});

test('checks the audiences again on the same account and starts over on another one', async () => {
  const workspaceId = await createWorkspace();
  const { targetId } = await createAudience(database, workspaceId);
  await database
    .update(audienceTargets)
    .set({ status: 'ready', syncedRevision: 1, externalAudienceId: 'segment', leadCount: 3 })
    .where(eq(audienceTargets.id, targetId));
  await database.insert(audienceMembers).values({
    targetId,
    memberKey: 'key',
    identifiers: ['email'],
    state: 'sent',
    sentDetails: 'details',
    seenIn: randomUUID(),
  });
  await database.insert(audienceSyncs).values({ targetId, kind: 'daily', revision: 1 });

  expect(await connect(workspaceId)).toMatchObject({ targetIds: [targetId] });
  expect(await readTarget(targetId)).toMatchObject({
    status: 'ready',
    externalAudienceId: 'segment',
    requestedRevision: 2,
    requestedKind: 'manual',
  });

  await connect(workspaceId, {
    account: { id: '7007', name: 'Second', currency: undefined, loginAccountId: undefined },
  });
  expect(await readTarget(targetId)).toMatchObject({
    status: 'making',
    externalAccountId: '7007',
    externalAudienceId: null,
    requestedRevision: 3,
    requestedKind: 'first',
    leadCount: 0,
  });
  expect(await database.$count(audienceMembers, eq(audienceMembers.targetId, targetId))).toBe(0);
  const syncs = await database
    .select({ status: audienceSyncs.status, failure: audienceSyncs.failure })
    .from(audienceSyncs)
    .where(eq(audienceSyncs.targetId, targetId));
  expect(syncs).toEqual([{ status: 'failed', failure: 'signed_out' }]);
});

test('counts only the workflows whose current version uses a resource', async () => {
  const workspaceId = await createWorkspace();
  const other = await createWorkspace();
  const audienceId = randomUUID();
  const { workflowId, versionId } = await createWorkflow(database, workspaceId);
  const elsewhere = await createWorkflow(database, other);
  await database.insert(workflowUses).values([
    { versionId, resource: 'audience', resourceId: audienceId },
    { versionId, resource: 'slack', resourceId: 'C1' },
    { versionId, resource: 'slack', resourceId: 'C2' },
    { versionId: elsewhere.versionId, resource: 'slack', resourceId: 'C1' },
  ]);

  const uses = { workspaceId, resource: 'audience', resourceId: audienceId } as const;
  expect(await countWorkflowsUsing(database, uses)).toBe(1);
  expect(await countWorkflowsUsing(database, { workspaceId, resource: 'slack' })).toBe(1);

  await database
    .insert(workflowVersions)
    .values({ workflowId, number: 2, definition, createdBy: 'user_1' });
  await database.update(workflows).set({ currentVersion: 2 }).where(eq(workflows.id, workflowId));
  expect(await countWorkflowsUsing(database, uses)).toBe(0);
});

test('counts audiences that still use a platform', async () => {
  const workspaceId = await createWorkspace();
  const { targetId } = await createAudience(database, workspaceId);
  expect(await countAudiencesOn(database, { workspaceId, platform: 'linkedin' })).toBe(1);
  expect(await countAudiencesOn(database, { workspaceId, platform: 'meta' })).toBe(0);
  await database
    .update(audienceTargets)
    .set({ removedAt: at })
    .where(eq(audienceTargets.id, targetId));
  expect(await countAudiencesOn(database, { workspaceId, platform: 'linkedin' })).toBe(0);
});

test('counts the audiences that stay in one ad account, and who still has to leave them', async () => {
  const workspaceId = await createWorkspace();
  const old = { workspaceId, platform: 'linkedin' as const, externalAccountId: '5001' };
  const addAudience = async (
    people: Partial<Record<string, typeof audienceMembers.$inferInsert.state>>,
    {
      owner = workspaceId,
      ...change
    }: Partial<typeof audienceTargets.$inferInsert> & {
      owner?: string;
    } = {},
  ) => {
    const { targetId } = await createAudience(database, owner);
    await database
      .update(audienceTargets)
      .set({ externalAudienceId: 'segment', ...change })
      .where(eq(audienceTargets.id, targetId));
    await database.insert(audienceMembers).values(
      Object.entries(people).map(([memberKey, state = 'sent']) => ({
        ...{ targetId, memberKey, state, identifiers: [memberKey] },
        ...{ sentDetails: 'details', seenIn: targetId },
      })),
    );
  };
  const leaves = { ada: 'pending_remove' } as const;
  const count = (change: Partial<typeof old> | { platform: 'meta' } = {}) =>
    countStaying(database, { ...old, ...change });
  expect(await count()).toEqual({ stayingCount: 0, leavingCount: 0 });

  await addAudience({ ...leaves, ben: 'pending_remove', cleo: 'sent', dan: 'pending_replace' });
  await addAudience({ ...leaves, eve: 'pending_add', finn: 'refused' });
  await addAudience({ gus: 'sent' });
  await addAudience({ gus: 'sent' }, { externalAudienceId: null, makeStartedAt: at });
  await addAudience({ gus: 'sent' }, { externalAudienceId: null, removedAt: at, goneAt: at });
  await addAudience(leaves, { platform: 'meta' });
  await addAudience(leaves, { externalAccountId: '5002' });
  await addAudience(leaves, { owner: await createWorkspace() });
  expect(await count()).toEqual({ stayingCount: 3, leavingCount: 3 });

  await addAudience(leaves, { removedAt: at, removeFailure: 'in_use' });
  await addAudience({ gus: 'sent' }, { removedAt: at });
  expect(await count()).toEqual({ stayingCount: 5, leavingCount: 4 });
  expect(await count({ platform: 'meta' })).toEqual({ stayingCount: 1, leavingCount: 1 });
  const elsewhere = { externalAccountId: '5002' };
  expect(await count(elsewhere)).toEqual({ stayingCount: 1, leavingCount: 1 });

  await connect(workspaceId);
  expect(await count(elsewhere)).toEqual({ stayingCount: 0, leavingCount: 0 });
  expect(await count()).toEqual({ stayingCount: 5, leavingCount: 4 });

  const account = { id: '7007', name: 'Second', currency: undefined, loginAccountId: undefined };
  await connect(workspaceId, { account });
  expect(await count()).toEqual({ stayingCount: 2, leavingCount: 1 });
  expect(await count({ externalAccountId: '7007' })).toEqual({ stayingCount: 0, leavingCount: 0 });
});

test('closes and wipes an account of its own workspace only', async () => {
  const workspaceId = await createWorkspace();
  const { connectionId } = await connect(workspaceId);
  const other = await createWorkspace();

  expect(await startClosing(database, { workspaceId: other, connectionId, at })).toBe('not_found');
  expect(await startClosing(database, { workspaceId, connectionId, at })).toBe('closing');
  expect(await startClosing(database, { workspaceId, connectionId, at })).toBe('closing');
  expect(await wipeConnection(database, connectionId)).toBe(true);
  expect(await readConnection(database, connectionId)).toMatchObject({
    status: 'closed',
    accessToken: null,
    refreshToken: null,
  });
  expect(await startClosing(database, { workspaceId, connectionId, at })).toBe('closed');
});

test('knows when another connection depends on the same permission', async () => {
  const personId = randomUUID();
  const person = { id: personId, name: undefined };
  const first = await connect(await createWorkspace(), { person });
  const grant = {
    platform: 'linkedin',
    reaches: 'same_person',
    personId,
    placeId: '5001',
    exceptId: first.connectionId,
  } as const;
  expect(await isGrantShared(database, grant)).toBe(false);
  await connect(await createWorkspace(), { person });
  expect(await isGrantShared(database, grant)).toBe(true);
});

test('claims a sign-in once, only for the person who started it, and before it expires', async () => {
  const workspaceId = await createWorkspace();
  const signIn = {
    workspaceId,
    userId: 'user_1',
    platform: 'linkedin' as const,
    stateHash: randomUUID(),
  };
  const signInId = await createSignIn(database, {
    ...signIn,
    returnTo: '/ads',
    at,
    expiresAt: new Date(at.getTime() + hour),
    sealVerifier: (id) => `verifier of ${id}`,
  });

  const later = new Date(at.getTime() + 2 * hour);
  expect(await claimSignIn(database, { ...signIn, at: later })).toEqual({ outcome: 'expired' });
  expect(await claimSignIn(database, { ...signIn, platform: 'meta', at })).toEqual({
    outcome: 'expired',
  });
  expect(await claimSignIn(database, { ...signIn, userId: 'user_2', at })).toEqual({
    outcome: 'other_owner',
  });
  const claims = await Promise.all(
    Array.from({ length: 5 }, () => claimSignIn(database, { ...signIn, at })),
  );
  expect(claims.filter(({ outcome }) => outcome === 'claimed')).toHaveLength(1);
  expect(claims.find(({ outcome }) => outcome === 'claimed')).toMatchObject({
    signIn: { id: signInId, codeVerifier: `verifier of ${signInId ?? ''}` },
  });
});

test('wipes the tokens of a sign-in that ended', async () => {
  const signInId = await startExchange(await createWorkspace());
  await offerAccounts(database, {
    signInId,
    tokens: {
      accessToken: 'sealed',
      refreshToken: 'sealed too',
      scopes: [],
      accessTokenExpiresAt: undefined,
      signInEndsAt: undefined,
    },
    person: { id: 'person', name: 'Ada' },
    expiresAt: new Date(at.getTime() + hour),
  });
  expect(await endSignIn(database, signInId)).toMatchObject({ accessToken: 'sealed' });
  expect(await endSignIn(database, signInId)).toBeUndefined();
  const { accessToken, refreshToken, codeVerifier, status } = takeFirst(
    await database.select().from(connectionSignIns).where(eq(connectionSignIns.id, signInId)),
  );
  expect({ accessToken, refreshToken, codeVerifier, status }).toEqual({
    accessToken: null,
    refreshToken: null,
    codeVerifier: null,
    status: 'failed',
  });
});

test('refuses more than 20 sign-ins of one person in 10 minutes', async () => {
  const workspaceId = await createWorkspace();
  const start = (time: Date) =>
    createSignIn(database, {
      workspaceId,
      userId: 'user_busy',
      platform: 'linkedin',
      stateHash: randomUUID(),
      returnTo: '/ads',
      at: time,
      expiresAt: new Date(time.getTime() + hour),
      sealVerifier: () => null,
    });
  for (let count = 0; count < 20; count += 1) {
    expect(await start(at)).toBeDefined();
  }
  expect(await start(at)).toBeUndefined();
  expect(await start(new Date(at.getTime() + 11 * 60_000))).toBeDefined();
});
