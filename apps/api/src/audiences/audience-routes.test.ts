import { randomUUID } from 'node:crypto';
import { addToDoNotContact, claimDataSource, startClosing } from '@swift-wing/database';
import {
  audienceDetailSchema,
  audienceListSchema,
  audienceOptionsSchema,
  describeTick,
  estimateSchema,
  googleTick,
  leadKeys,
  syncsSchema,
  usNoticeTick,
} from '@swift-wing/shared';
import type { AdPlatform } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { openAdsApi } from '../../tests/open-ads-api.ts';
import type { AdsWorkspace, ApiLead } from '../../tests/open-ads-api.ts';

const { database, findUserName, logLines, openWorkspace, query, signals, temporal } =
  await openAdsApi();

const idSchema = z.object({ id: z.uuid() });
const buyers = [
  { name: 'Ada Lovelace', company: 'Engines', work_email: 'ada@engines.example' },
  { name: 'Grace Hopper', company: 'Compilers' },
] satisfies ApiLead[];
const byEmail = { name: false, email: true, phone: false };

function input({ listId, ...change }: { listId: string } & Record<string, unknown>) {
  return {
    requestId: randomUUID(),
    listId,
    name: `Freight buyers ${randomUUID()}`,
    platforms: ['linkedin'],
    match: byEmail,
    ticks: { answers: ['Tick box'], usNotice: true },
    ...change,
  };
}

async function openAds(
  platforms: readonly AdPlatform[] = ['linkedin'],
  leads: readonly ApiLead[] = buyers,
) {
  const workspace = await openWorkspace();
  const connectionIds: string[] = [];
  for (const platform of platforms) {
    connectionIds.push(await workspace.connect(platform));
  }
  return { ...workspace, connectionIds, listId: await workspace.createList(leads) };
}

async function create(send: AdsWorkspace['send'], body: ReturnType<typeof input>) {
  const response = await send('POST', '/audiences', body);
  expect(response.status).toBe(201);
  return idSchema.parse(response.body).id;
}

function listTicks(audienceId: string) {
  return query<Record<string, unknown>>(
    `select kind::text, answers, wording, platforms::text[], matched_by, given_by_name
     from audience_permissions where audience_id = $1 order by kind::text`,
    [audienceId],
  );
}

async function readAudience(send: AdsWorkspace['send'], id: string) {
  return audienceDetailSchema.parse((await send('GET', `/audiences/${id}`)).body);
}

test('makes an audience with its targets, its daily time and the ticks given', async () => {
  const { listId, send } = await openAds(['linkedin', 'google_ads']);
  const body = input({
    listId,
    platforms: ['google_ads', 'linkedin'],
    ticks: { answers: ['Tick box', 'tick box '], usNotice: true, google: true },
  });

  const id = await create(send, body);
  const list = audienceListSchema.parse((await send('GET', '/audiences')).body);
  const audience = await readAudience(send, id);

  expect(list.audiences.map(({ name }) => name)).toEqual([body.name]);
  expect(signals).toEqual([
    expect.stringMatching(/^audience-sync-/),
    expect.stringMatching(/^audience-sync-/),
  ]);
  expect(audience).toMatchObject({
    name: body.name,
    list: { id: listId, name: 'Freight buyers', isDeleted: false },
    targets: [
      { platform: 'linkedin', accountName: 'Kestrel Robotics EMEA', state: 'sending' },
      { platform: 'google_ads', accountName: 'Kestrel Robotics', state: 'sending' },
    ],
    match: byEmail,
    isPaused: false,
    isDeleted: false,
    createdByName: 'Ada Lovelace',
    closingCountries: [],
    leftOut: [],
  });
  const platforms = ['google_ads', 'linkedin'];
  const given = { platforms, matched_by: ['email'], given_by_name: 'Ada Lovelace' };
  expect(await listTicks(id)).toEqual([
    {
      ...{ ...given, kind: 'agreement', answers: ['Tick box', 'tick box '] },
      wording: describeTick('agreement', ['linkedin', 'google_ads']),
    },
    {
      ...{ ...given, platforms: ['google_ads'], kind: 'google_first_party' },
      ...{ answers: [], wording: googleTick },
    },
    { ...given, kind: 'us_notice', answers: [], wording: usNoticeTick },
  ]);
});

const wrongTicks: [string, object][] = [
  ['the same answer twice', { answers: ['Tick box', 'Tick box'] }],
  ['an empty answer', { answers: [' '] }],
  ['an answer that is too long', { answers: ['a'.repeat(301)] }],
  ['too many answers', { answers: Array.from({ length: 501 }, (_, index) => `Answer ${index}`) }],
  ['something that is no answer', { answers: [7] }],
];

test.each(wrongTicks)('refuses %s and stores nothing', async (_, ticks) => {
  const { listId, send } = await openAds();
  const answer = await send('POST', '/audiences', input({ listId, ticks }));
  expect(answer.status).toBe(400);
  expect(JSON.stringify(answer.body) + logLines.join('')).not.toContain('Tick box');
  expect((await send('GET', '/audiences')).body).toEqual({ audiences: [] });
});

test('takes as many long answers as the form may show', async () => {
  const { listId, send } = await openAds();
  const answers = Array.from({ length: 500 }, (_, index) => String(index).padEnd(300, 'م'));
  const id = await create(send, input({ listId, ticks: { answers } }));
  expect(await listTicks(id)).toMatchObject([{ kind: 'agreement', answers }]);
});

test('an old open page gives no tick, and nothing it says about the words is taken', async () => {
  const { listId, send } = await openAds(['google_ads']);
  const old = {
    ...{ listId, requestId: randomUUID(), name: 'Buyers' },
    ...{ match: byEmail, platforms: ['google_ads'] },
  };
  const sent = { ...old, hasPermission: true, hasGooglePermission: true };
  const { body, status } = await send('POST', '/audiences', sent);
  expect(status).toBe(201);
  const { id } = idSchema.parse(body);
  expect(await listTicks(id)).toEqual([]);

  const ticks = { usNotice: true, wording: 'Anything', platforms: ['meta'] };
  const settings = { ...old, ticks, wording: 'Anything' };
  expect((await send('POST', `/audiences/${id}/settings`, settings)).status).toBe(204);
  expect(await listTicks(id)).toMatchObject([
    { kind: 'us_notice', platforms: ['google_ads'], wording: usNoticeTick },
  ]);
});

test('saves everything while Temporal is away', async () => {
  const { listId, send } = await openAds();
  temporal.isAway = true;

  const id = await create(send, input({ listId }));
  const synced = await send('POST', `/audiences/${id}/syncs`);
  const deleted = await send('POST', `/audiences/${id}/delete`);

  expect([synced.status, deleted.status].every((status) => status < 300)).toBe(true);
  expect(
    await query('select deleted_at is not null as "isDeleted" from audiences where id = $1', [id]),
  ).toEqual([{ isDeleted: true }]);
});

test('makes one audience for the same request, also when sent ten times at once', async () => {
  const { listId, send } = await openAds();
  const body = input({ listId });

  const answers = await Promise.all(
    Array.from({ length: 10 }, () => send('POST', '/audiences', body)),
  );

  const ids = answers.map((answer) => idSchema.parse(answer.body).id);
  expect(new Set(ids).size).toBe(1);
  expect(answers.filter(({ status }) => status === 201)).toHaveLength(1);
  expect(answers.filter(({ status }) => status === 200)).toHaveLength(9);
});

test.each([
  [{ match: { name: false, email: false, phone: true } }, 'match'],
  [{ match: { name: false, email: false, phone: false } }, 'match'],
])('refuses %o and stores nothing', async (change, field) => {
  const { listId, send } = await openAds(['linkedin', 'google_ads']);

  const { status, body } = await send('POST', '/audiences', input({ listId, ...change }));

  expect(status).toBe(422);
  expect(body).toMatchObject({ field });
  expect((await send('GET', '/audiences')).body).toEqual({ audiences: [] });
});

test('says what is in the way of a new audience', async () => {
  const { listId, send } = await openAds();
  const other = await openAds();
  const body = input({ listId, name: 'Freight buyers' });
  await create(send, body);

  const sameName = await send('POST', '/audiences', {
    ...body,
    requestId: randomUUID(),
    name: ' FREIGHT buyers ',
  });
  const notConnected = await send('POST', '/audiences', input({ listId, platforms: ['meta'] }));
  const foreignList = await send('POST', '/audiences', input({ listId: other.listId }));
  const twice = await send(
    'POST',
    '/audiences',
    input({ listId, platforms: ['linkedin', 'linkedin'] }),
  );

  expect(sameName.status).toBe(409);
  expect(sameName.body).toMatchObject({
    error: 'You already have an audience with this name.',
    field: 'name',
  });
  expect(notConnected.status).toBe(409);
  expect(notConnected.body).toMatchObject({
    error: "Meta isn't connected.",
    field: 'platforms',
  });
  expect(foreignList.status).toBe(404);
  expect(foreignList.body).toMatchObject({ error: 'This list does not exist.' });
  expect(twice.status).toBe(400);
});

test('stores nothing when the name of the person cannot be read', async () => {
  const { listId, send } = await openAds();
  findUserName.mockRejectedValueOnce(new Error('Clerk is down'));

  expect((await send('POST', '/audiences', input({ listId }))).status).toBe(500);

  expect((await send('GET', '/audiences')).body).toEqual({ audiences: [] });
});

test('offers the lists, the ad platforms and the names in use', async () => {
  const { listId, send } = await openAds();
  const body = input({ listId });
  await create(send, body);

  const options = audienceOptionsSchema.parse((await send('GET', '/audiences/options')).body);

  expect(options.names).toEqual([body.name]);
  expect(options.lists).toEqual([{ id: listId, name: 'Freight buyers', leadCount: 2 }]);
  expect(
    options.platforms.map(({ platform, state, audienceCount }) => [platform, state, audienceCount]),
  ).toEqual([
    ['linkedin', 'connected', 1],
    ['meta', 'not_connected', 0],
    ['google_ads', 'not_connected', 0],
  ]);
});

async function estimate(send: AdsWorkspace['send'], listId: string, change = {}) {
  const { body } = await send('POST', '/audiences/estimate', {
    listId,
    platforms: ['linkedin', 'meta', 'google_ads'],
    match: { name: true, email: true, phone: true },
    ...change,
  });
  return estimateSchema.parse(body);
}

test('estimates how many people each platform can look for', async () => {
  const { listId, send, workspaceId } = await openAds(
    [],
    [
      ...buyers,
      { name: 'Alan Turing', company: 'Bletchley', work_email: 'alan@bletchley.example' },
    ],
  );
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: leadKeys({ work_email: 'alan@bletchley.example' }),
  });

  const people = { about: null, nobodyBecause: null };
  const unconfirmed = (count: number) => ({ country: 'US', reason: 'not_confirmed', count });
  const nobody = { waiting: 0, given: null };
  const optedOut = { country: 'US', reason: 'do_not_contact', count: 1 };
  const noDetails = { country: 'US', reason: 'no_details', count: 1 };
  const without = (missing: string[], groups: unknown[]) => ({
    ...{ ...people, missing, upTo: 0, leftOut: groups },
  });
  const oneOfEach = [optedOut, noDetails, unconfirmed(1)];
  expect(await estimate(send, listId)).toEqual({
    leadCount: 3,
    withNameAndCompany: 2,
    withEmail: 1,
    withPhone: 0,
    platforms: [
      {
        ...{ ...people, platform: 'linkedin', upTo: 2, leftOut: [optedOut] },
        withoutTicks: [without(['us_notice'], [unconfirmed(2), optedOut])],
      },
      {
        ...{ ...people, platform: 'meta', upTo: 1, leftOut: [optedOut, noDetails] },
        withoutTicks: [without(['us_notice'], oneOfEach)],
      },
      {
        ...{ ...people, platform: 'google_ads', upTo: 1, leftOut: [optedOut, noDetails] },
        withoutTicks: [
          without(['google_first_party'], oneOfEach),
          without(['us_notice'], oneOfEach),
        ],
      },
    ],
    needs: {
      ...{ answers: [], otherAnswers: 0, hasUsPeople: true, hasGooglePeople: true },
      ...{ agreement: nobody, usNotice: { waiting: 2, given: null } },
      google: { waiting: 1, given: null },
      waitingFor: [
        { kinds: ['us_notice', 'google_first_party'], count: 1 },
        { kinds: ['us_notice'], count: 1 },
      ],
    },
  });
});

test('says "about" once the workspace has results for 300 people', async () => {
  const { listId, send } = await openAds();
  const id = await create(send, input({ listId }));
  const setResult = (usable: number, matched: number) =>
    query(
      `update audience_targets set status = 'ready', lead_count = $2, usable_count = $2,
         matched_count = $3, is_matched_exact = true where audience_id = $1`,
      [id, usable, matched],
    );
  const readAbout = async () =>
    (await estimate(send, listId)).platforms.map(({ about, withoutTicks }) => [
      about,
      ...withoutTicks.map((count) => count.about),
    ]);

  await setResult(299, 299);
  expect(await readAbout()).toEqual([
    [null, null],
    [null, null],
    [null, null, null],
  ]);
  await setResult(300, 150);
  expect(await readAbout()).toEqual([
    [1, null],
    [null, null],
    [null, null, null],
  ]);
});

test('estimates nothing for the list of another workspace', async () => {
  const { send } = await openAds([]);
  const { listId } = await openAds([]);

  const { status, body } = await send('POST', '/audiences/estimate', {
    listId,
    platforms: [],
    match: byEmail,
  });

  expect(status).toBe(404);
  expect(body).toMatchObject({ error: 'This list does not exist.' });
});

test('syncs on request, unless it is paused or the list is gone', async () => {
  const { listId, send } = await openAds();
  const id = await create(send, input({ listId }));
  const sync = () => send('POST', `/audiences/${id}/syncs`);
  const readRevision = async () => {
    const [row] = await query<{ revision: number }>(
      'select requested_revision as revision from audience_targets where audience_id = $1',
      [id],
    );
    return row?.revision;
  };

  expect((await sync()).status).toBe(202);
  expect(await readRevision()).toBe(2);
  expect((await send('POST', `/audiences/${id}/pause`)).status).toBe(204);
  expect((await send('POST', `/audiences/${id}/pause`)).status).toBe(204);
  expect(await readAudience(send, id)).toMatchObject({ isPaused: true });
  const paused = await sync();
  expect(paused.status).toBe(409);
  expect(paused.body).toMatchObject({ error: 'Resume the sync first.' });
  expect((await send('POST', `/audiences/${id}/resume`)).status).toBe(204);
  expect((await send('POST', `/audiences/${id}/resume`)).status).toBe(204);
  expect(await readRevision()).toBe(3);
  await query('update sheets set deleted_at = now() where id = $1', [listId]);
  const gone = await sync();

  expect(gone.status).toBe(409);
  expect(gone.body).toMatchObject({ error: 'The list was deleted.' });
});

test('syncs while one account still works, and names the reason when none does', async () => {
  const { connectionIds, listId, send, workspaceId } = await openAds(['linkedin', 'meta']);
  const id = await create(send, input({ listId, platforms: ['linkedin', 'meta'] }));
  const [linkedin = '', meta = ''] = connectionIds;
  const sync = () => send('POST', `/audiences/${id}/syncs`);
  await query("update connections set status = 'signed_out', signed_out_at = now() where id = $1", [
    meta,
  ]);

  expect((await sync()).status).toBe(202);
  await startClosing(database, { workspaceId, connectionId: linkedin, at: new Date() });
  const disconnected = await sync();
  await query('update audiences set deleted_at = null where id = $1', [id]);

  expect(disconnected.status).toBe(409);
  expect(disconnected.body).toMatchObject({ error: 'LinkedIn is disconnected.' });
  const { platforms } = audienceOptionsSchema.parse((await send('GET', '/audiences/options')).body);
  expect(platforms.map(({ state, stoppedAt }) => [state, typeof stoppedAt])).toEqual([
    ['not_connected', 'string'],
    ['signed_out', 'string'],
    ['not_connected', 'object'],
  ]);
});

test('changes the name, the platforms and the ways of matching', async () => {
  const { listId, send } = await openAds(['linkedin', 'meta']);
  const id = await create(send, input({ listId }));
  const other = input({ listId });
  await create(send, other);
  const save = (change: object) =>
    send('POST', `/audiences/${id}/settings`, { ...input({ listId, name: 'Buyers' }), ...change });

  const taken = await save({ name: other.name });
  const missing = await save({ platforms: ['google_ads'] });
  const saved = await save({
    platforms: ['meta'],
    match: { name: false, email: true, phone: true },
  });

  expect([taken.status, missing.status, saved.status]).toEqual([409, 409, 204]);
  expect(await readAudience(send, id)).toMatchObject({
    name: 'Buyers',
    match: { name: false, email: true, phone: true },
    targets: [{ platform: 'meta' }],
  });
});

test('asks a platform again to delete the audience it kept', async () => {
  const { connectionIds, listId, send, workspaceId } = await openAds(['linkedin', 'meta']);
  const body = input({ listId, platforms: ['linkedin', 'meta'] });
  const id = await create(send, body);
  await send('POST', `/audiences/${id}/settings`, { ...body, platforms: ['linkedin'] });
  await query(
    `update audience_targets set remove_failure = 'in_use'
     where audience_id = $1 and removed_at is not null`,
    [id],
  );
  expect((await readAudience(send, id)).targets).toMatchObject([
    { platform: 'linkedin', isRemoved: false },
    { platform: 'meta', state: 'failed', failure: 'in_use', isRemoved: true },
  ]);
  const [connectionId = ''] = connectionIds;
  await startClosing(database, { workspaceId, connectionId, at: new Date() });
  expect((await send('POST', `/audiences/${id}/syncs`)).status).toBe(409);

  signals.length = 0;
  const repeated = await send('POST', `/audiences/${id}/removals`);
  const other = await openAds();
  const foreign = await other.send('POST', `/audiences/${id}/removals`);

  expect([repeated.status, foreign.status]).toEqual([202, 404]);
  expect(signals).toEqual([expect.stringMatching(/^audience-remove-/)]);
  expect((await readAudience(send, id)).targets).toMatchObject([{ platform: 'linkedin' }]);
});

test('shows the history in pages, newest first', async () => {
  const { listId, send } = await openAds();
  const id = await create(send, input({ listId }));
  await query(
    `insert into audience_syncs (target_id, kind, revision, status, finished_at)
     select t.id, 'daily', 1, 'finished', now() from audience_targets t, generate_series(1, 55)
     where t.audience_id = $1`,
    [id],
  );
  const read = async (before = '') =>
    syncsSchema.parse((await send('GET', `/audiences/${id}/syncs${before}`)).body);

  const newest = await read();
  const older = await read(`?before=${newest.olderBefore ?? ''}`);

  expect([newest.syncs.length, older.syncs.length]).toEqual([50, 5]);
  expect(older.olderBefore).toBeNull();
  expect((await send('GET', `/audiences/${id}/syncs?before=x`)).status).toBe(400);
});

test('deletes an audience once and for all, and frees its name', async () => {
  const { listId, send } = await openAds();
  const body = input({ listId });
  const id = await create(send, body);

  signals.length = 0;
  expect((await send('POST', `/audiences/${id}/delete`)).status).toBe(204);
  expect(signals).toEqual([expect.stringMatching(/^audience-remove-/)]);
  expect((await send('POST', `/audiences/${id}/delete`)).status).toBe(204);

  expect((await send('GET', `/audiences/${id}`)).status).toBe(404);
  expect((await send('POST', `/audiences/${id}/syncs`)).status).toBe(404);
  expect((await send('GET', '/audiences')).body).toEqual({ audiences: [] });
  await create(send, { ...body, requestId: randomUUID() });
});

test('hides every audience from other workspaces', async () => {
  const { listId, send } = await openAds();
  const other = await openAds();
  const id = await create(send, input({ listId }));
  const url = `/audiences/${id}`;

  const answers = [
    await other.send('GET', url),
    await other.send('GET', `${url}/syncs`),
    await other.send('POST', `${url}/syncs`),
    await other.send('POST', `${url}/pause`),
    await other.send('POST', `${url}/resume`),
    await other.send('POST', `${url}/settings`, input({ listId: other.listId })),
    await other.send('POST', `${url}/delete`),
    await other.send('GET', '/audiences/unknown'),
  ];

  for (const { status, body } of answers) {
    expect(status).toBe(404);
    expect(body).toMatchObject({ error: 'This audience does not exist.' });
  }
  expect(await readAudience(send, id)).toMatchObject({ isPaused: false });
});

test('sample data stays here, and asking to sync says so', async () => {
  const { listId, send } = await openAds();
  const id = await create(send, input({ listId }));
  await claimDataSource(database, { mode: 'sample', at: new Date() });

  const { status, body } = await send('POST', `/audiences/${id}/syncs`);

  expect(status).toBe(409);
  expect(body).toMatchObject({ error: 'Sample data is never sent to an ad platform.' });
  expect((await readAudience(send, id)).targets).toMatchObject([{ state: 'sample_data' }]);
});
