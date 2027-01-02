import { randomUUID } from 'node:crypto';
import { describeTick } from '@swift-wing/shared';
import type { AdPlatform, AudienceTicks, TickNeed } from '@swift-wing/shared';
import { and, asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addAudienceMember,
  changeAudience,
  createAudience,
  deleteAudience,
  findAudience,
  listNewestTicks,
  pauseAudience,
  purgeAudiences,
  readGivenTicksOf,
  readTarget,
  saveRemovalPlan,
  startRemovalPlan,
} from '../src/index.ts';
import type { NewAudience } from '../src/index.ts';
import {
  audiencePermissions,
  audiences,
  audienceTargets,
  connections,
  sheets,
} from '../src/schema/index.ts';
import { newConnection } from './audience-fixture.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const at = new Date();
const platformsSetUp = ['linkedin', 'meta', 'google_ads'] as const;
const byEmail = { name: false, email: true, phone: false };
const byBoth = { ...byEmail, phone: true };
const none: AudienceTicks = { answers: [], usNotice: false, google: false };
const plugin = 'Tick box in our plugin';
type Change = Partial<Pick<NewAudience, 'match' | 'name' | 'platforms' | 'ticks'>>;

async function open(change: Change = {}) {
  const requestId = randomUUID();
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, { workspaceId, name: 'Buyers', leads: [] });
  for (const platform of platformsSetUp) {
    await database.insert(connections).values({ ...newConnection(workspaceId), platform });
  }
  const saved = {
    ...{ workspaceId, name: 'Buyers', platforms: ['meta' as const], match: byEmail, at },
    ...{ person: { userId: 'user_1', userName: 'Ines Falk' }, ticks: none },
  };
  const create = (again: Change = {}) =>
    createAudience(database, {
      ...{ ...saved, ...change, ...again, companyCountries: ['US'], sheetId },
      ...{ requestId, dailyMinute: 360, nextCheckAt: at },
    });
  const created = await create();
  if (created.status !== 'created') throw new Error(created.status);
  const { audienceId } = created;
  const listTargets = () =>
    database
      .select()
      .from(audienceTargets)
      .where(eq(audienceTargets.audienceId, audienceId))
      .orderBy(asc(audienceTargets.id));
  return {
    ...{ audienceId, create, sheetId, workspaceId, listTargets },
    save: (next: Change, userName = 'Ines Falk') =>
      changeAudience(database, {
        ...{ ...saved, ...change, ticks: none, ...next, audienceId },
        person: { userId: 'user_2', userName },
      }),
    listTicks: () =>
      database
        .select()
        .from(audiencePermissions)
        .where(eq(audiencePermissions.workspaceId, workspaceId))
        .orderBy(asc(audiencePermissions.givenAt), asc(audiencePermissions.id)),
    given: async (platform: AdPlatform = 'meta') => {
      const target = (await listTargets()).find((one) => one.platform === platform);
      const record = await readTarget(database, target?.id ?? '');
      if (record === undefined) throw new Error('No target');
      return readGivenTicksOf(database, record);
    },
    plan: (platform: AdPlatform, tickNeeds: TickNeed[]) =>
      database
        .update(audienceTargets)
        .set({
          tickNeeds,
          ...{ listReadAt: new Date(), needsCountedAt: new Date() },
          syncedRevision: audienceTargets.requestedRevision,
        })
        .where(
          and(eq(audienceTargets.audienceId, audienceId), eq(audienceTargets.platform, platform)),
        ),
    unconfirmed: async () =>
      (await findAudience(database, { workspaceId, audienceId, platformsSetUp, at }))?.unconfirmed,
  };
}

test('a tick is stored with its words, its answers, platforms, ways, person and time', async () => {
  const platforms: AdPlatform[] = ['linkedin', 'meta', 'google_ads'];
  const answers = [plugin, 'tick box in our plugin', 'على ورقة'];
  const audience = await open({
    ...{ platforms, match: byBoth },
    ticks: { answers, usNotice: true, google: true },
  });
  const stored = {
    ...{ platforms, matchedBy: ['email', 'phone'], audienceName: 'Buyers' },
    ...{ givenBy: 'user_1', givenByName: 'Ines Falk' },
  };
  const ticks = await audience.listTicks();

  expect(ticks).toMatchObject([
    {
      ...{ ...stored, kind: 'agreement', answers },
      wording:
        'They gave us these details themselves and agreed to ads on Meta, LinkedIn and Google Ads. It was their choice, not a condition.',
    },
    { ...stored, kind: 'us_notice', answers: [], wording: describeTick('us_notice', platforms) },
    {
      ...{ ...stored, kind: 'google_first_party', answers: [], platforms: ['google_ads'] },
      wording:
        "These people gave us their details directly, and we accept Google's Customer Match policy",
    },
  ]);
  for (const { givenAt } of ticks) {
    expect(Math.abs(givenAt.getTime() - Date.now())).toBeLessThan(60_000);
  }
});

test('nothing is stored for a tick that was not given, and Google has its own only at Google', async () => {
  const audience = await open();
  expect(await audience.listTicks()).toEqual([]);
  await audience.save({ name: 'Renamed' });
  await audience.save({ ticks: { ...none, google: true } });
  expect(await audience.listTicks()).toEqual([]);
  expect(await audience.given()).toEqual({
    ...{ answers: new Set(), hasUsNotice: false, hasGoogleTick: false },
  });
});

test('the newest tick replaces the one before, and an older one stays while no new one is given', async () => {
  const audience = await open({ ticks: { ...none, answers: [plugin, 'On paper'] } });
  const platforms: AdPlatform[] = ['linkedin', 'meta'];
  const both = { platforms };

  await audience.save(both);
  expect((await audience.given()).answers).toEqual(new Set([plugin, 'On paper']));
  expect((await audience.given('linkedin')).answers).toEqual(new Set());

  await audience.save({ ...both, ticks: { ...none, answers: ['On paper'] } }, 'Tom Fox');
  for (const platform of both.platforms) {
    expect((await audience.given(platform)).answers).toEqual(new Set(['On paper']));
  }
  expect((await audience.listTicks()).map(({ givenByName }) => givenByName)).toEqual([
    'Ines Falk',
    'Tom Fox',
  ]);
  const { audienceId, workspaceId } = audience;
  expect(await listNewestTicks(database, { audienceId, workspaceId })).toMatchObject([
    { kind: 'agreement', answers: ['On paper'], givenByName: 'Tom Fox' },
  ]);
  const stranger = { audienceId, workspaceId: randomUUID() };
  expect(await listNewestTicks(database, stranger)).toEqual([]);
});

test('of two people who tick at the same moment, the one who saved last counts', async () => {
  const audience = await open({ ticks: { ...none, answers: [plugin] } });
  const answers = Array.from({ length: 6 }, (_, index) => `Answer ${index}`);
  await Promise.all(
    answers.map((answer) => audience.save({ name: answer, ticks: { ...none, answers: [answer] } })),
  );
  const [stored] = await database
    .select({ name: audiences.name })
    .from(audiences)
    .where(eq(audiences.id, audience.audienceId));
  expect((await audience.given()).answers).toEqual(new Set([stored?.name]));
});

test('giving a tick asks every platform for a sync soon', async () => {
  const audience = await open({ platforms: ['linkedin', 'meta'] });
  const before = await audience.listTargets();
  const saved = await audience.save({
    ...{ platforms: ['linkedin', 'meta'], ticks: { ...none, usNotice: true } },
  });
  const after = await audience.listTargets();
  expect(saved).toMatchObject({ status: 'changed', targetIds: after.map(({ id }) => id) });
  expect(after.map(({ requestedRevision }) => requestedRevision)).toEqual(
    before.map(({ requestedRevision }) => requestedRevision + 1),
  );
});

test('a tick stays when its audience is deleted and purged', async () => {
  const audience = await open({ ticks: { ...none, answers: [plugin] } });
  const { audienceId, workspaceId } = audience;
  await deleteAudience(database, { workspaceId, audienceId, at });
  await database
    .update(audienceTargets)
    .set({ goneAt: at })
    .where(eq(audienceTargets.audienceId, audienceId));
  await purgeAudiences(database, { before: new Date(Date.now() + 1000) });
  expect(await database.$count(audiences, eq(audiences.id, audienceId))).toBe(0);
  expect(await audience.listTicks()).toMatchObject([
    { audienceId: null, audienceName: 'Buyers', answers: [plugin] },
  ]);
});

test('a tick given between two tries of one request is stored once, for what the person saw', async () => {
  const platforms: AdPlatform[] = ['meta', 'google_ads'];
  const audience = await open({ platforms });
  const ticks = { answers: [plugin], usNotice: true, google: true };
  const before = await audience.listTargets();
  const targetIds = before.map(({ id }) => id);
  const repeated = { status: 'repeated', audienceId: audience.audienceId };

  expect(await audience.create()).toEqual({ ...repeated, targetIds: [] });
  expect(await audience.create({ ticks })).toEqual({ ...repeated, targetIds });
  expect((await audience.listTicks()).map(({ kind }) => kind).toSorted()).toEqual([
    ...['agreement', 'google_first_party', 'us_notice'],
  ]);
  expect((await audience.listTargets()).map((target) => target.requestedRevision)).toEqual(
    before.map((target) => target.requestedRevision + 1),
  );
  expect(await audience.create({ ticks })).toEqual({ ...repeated, targetIds: [] });
  expect(await audience.listTicks()).toHaveLength(3);

  const more = { ...none, answers: [plugin, 'On paper'] };
  expect(await audience.create({ platforms: ['meta'], ticks: more })).toMatchObject({
    targetIds: [],
  });
  const wider = { match: byBoth, platforms: [...platforms, 'linkedin' as const] };
  expect(await audience.create({ ...wider, ticks: more })).toMatchObject({ targetIds });
  expect((await audience.listTicks()).at(-1)).toMatchObject({
    ...{ kind: 'agreement', answers: more.answers, platforms, matchedBy: ['email'] },
  });
});

test('the first request that arrives again after an edit changes no confirmation', async () => {
  const platforms: AdPlatform[] = ['meta', 'linkedin'];
  const first = { answers: [plugin, 'Old form'], usNotice: true, google: false };
  const audience = await open({ platforms, ticks: first });
  const newer = { ...none, answers: [plugin, 'On paper', 'At a fair'] };
  const repeated = { status: 'repeated', audienceId: audience.audienceId, targetIds: [] };
  await audience.save({ platforms, ticks: newer });
  await audience.save({ platforms: ['meta'], ticks: { ...none, usNotice: true } });
  await audience.save({ platforms });
  const before = { ticks: await audience.listTicks(), targets: await audience.listTargets() };

  expect(await audience.create()).toEqual(repeated);
  expect((await audience.given()).answers).toEqual(new Set(newer.answers));
  expect((await audience.given('linkedin')).hasUsNotice).toBe(false);
  expect(await audience.listTicks()).toEqual(before.ticks);
  expect(await audience.listTargets()).toEqual(before.targets);
});

test('a request that arrives again with a new answer never replaces answers confirmed since', async () => {
  const audience = await open();
  const { audienceId } = audience;
  const [target] = await audience.listTargets();
  const newer = { ...none, answers: [plugin, 'On paper'] };
  await audience.save({ ticks: newer });

  const other = { ...none, answers: [plugin, 'Old form'] };
  expect(await audience.create({ ticks: other })).toMatchObject({ audienceId, targetIds: [] });
  expect((await audience.given()).answers).toEqual(new Set(newer.answers));

  const all = { ...none, answers: [...newer.answers, 'Old form'] };
  expect(await audience.create({ ticks: { ...all, usNotice: true } })).toMatchObject({
    targetIds: [target?.id],
  });
  expect(await audience.given()).toMatchObject({
    ...{ answers: new Set(all.answers), hasUsNotice: true },
  });
});

const nobody = { leftOut: 0, kept: 0, otherAnswers: 0, otherKept: 0, asks: null };
const agreement = {
  kind: 'agreement',
  needed: 5,
  leftOut: 3,
  kept: 0,
  otherAnswers: 0,
  otherKept: 0,
} as const;
const usNotice = { ...agreement, kind: 'us_notice', needed: 4, leftOut: 0, kept: 4 } as const;
const google = { ...agreement, kind: 'google_first_party', needed: 9, kept: 4 } as const;

test('the page asks while the last plan left people out, also when paused, never without a list', async () => {
  const audience = await open({ platforms: ['meta', 'google_ads'] });
  const { audienceId, sheetId, workspaceId } = audience;

  await audience.plan('meta', [agreement, usNotice]);
  await audience.plan('google_ads', [google, agreement, usNotice]);
  const asked = [
    { platform: 'meta', ...nobody, leftOut: 3, kept: 4 },
    { platform: 'google_ads', ...nobody, leftOut: 3, kept: 4 },
  ];
  expect(await audience.unconfirmed()).toEqual(asked);

  await pauseAudience(database, { workspaceId, audienceId, at });
  expect(await audience.unconfirmed()).toEqual(asked);
  const leads = [{ work_email: 'ada@shop.example' }];
  const { rowIds } = await createLeadList(database, { workspaceId, name: 'Others', leads });
  const added = { workspaceId, audienceId, rowId: rowIds[0] ?? '', workflowId: randomUUID() };
  await database.transaction((transaction) => addAudienceMember(transaction, added));
  const setDeleted = (deletedAt: Date | null) =>
    database.update(sheets).set({ deletedAt }).where(eq(sheets.id, sheetId));
  await setDeleted(at);
  expect(await audience.unconfirmed()).toEqual([]);
  await setDeleted(null);
  expect(await audience.unconfirmed()).toEqual(asked);

  await audience.save({
    ...{ platforms: ['meta', 'google_ads'], ticks: { ...none, answers: [plugin], google: true } },
  });
  expect(await audience.unconfirmed()).toEqual([
    { platform: 'meta', ...nobody, kept: 4 },
    { platform: 'google_ads', ...nobody, kept: 4 },
  ]);
  await audience.save({
    ...{ platforms: ['meta', 'google_ads'], ticks: { ...none, usNotice: true } },
  });
  expect(await audience.unconfirmed()).toEqual([]);

  await audience.plan('meta', [{ ...agreement, leftOut: 1 }]);
  expect(await audience.unconfirmed()).toEqual([{ platform: 'meta', ...nobody, leftOut: 1 }]);
  await deleteAudience(database, { workspaceId, audienceId, at });
  expect((await audience.unconfirmed()) ?? []).toEqual([]);
});

test('the page asks at once when the tick does not cover a new platform or way', async () => {
  const ticks = { ...none, answers: [plugin] };
  const audience = await open({ ticks });
  const everybody = { ...agreement, leftOut: 0 };
  await audience.plan('meta', [everybody]);
  expect(await audience.unconfirmed()).toEqual([]);

  await audience.save({ platforms: ['linkedin', 'meta'] });
  expect(await audience.unconfirmed()).toEqual([
    { platform: 'linkedin', ...nobody, asks: 'again' },
  ]);
  await audience.save({ platforms: ['meta'] });
  expect(await audience.unconfirmed()).toEqual([]);
  await audience.save({ match: byBoth });
  expect(await audience.unconfirmed()).toEqual([{ platform: 'meta', ...nobody, asks: 'again' }]);
  await audience.save({ match: byBoth, ticks });
  expect(await audience.unconfirmed()).toEqual([]);
});

test('an older tick that nobody needs any more asks for nothing', async () => {
  const audience = await open({ ticks: { ...none, answers: [plugin], usNotice: true } });
  await audience.plan('meta', [{ ...usNotice, kept: 0 }]);
  await audience.save({ match: byBoth, ticks: { ...none, usNotice: true } });
  expect(await audience.unconfirmed()).toEqual([]);
});

test('before the first count the page asks only when a saved tick does not cover everything', async () => {
  const platforms: AdPlatform[] = ['linkedin', 'google_ads'];
  const audience = await open({ platforms });
  const { audienceId, workspaceId } = audience;
  const uncounted = platforms.map((platform) => ({ platform, ...nobody, asks: 'uncounted' }));
  expect(await audience.unconfirmed()).toEqual(uncounted);
  await pauseAudience(database, { workspaceId, audienceId, at });
  expect(await audience.unconfirmed()).toEqual(uncounted);

  const ticks = { ...none, usNotice: true };
  await audience.save({ platforms, ticks });
  expect(await audience.unconfirmed()).toEqual([]);
  await audience.save({ platforms, match: byBoth });
  expect(await audience.unconfirmed()).toEqual([
    { platform: 'google_ads', ...nobody, asks: 'again' },
  ]);

  await audience.plan('linkedin', []);
  await audience.plan('google_ads', []);
  expect(await audience.unconfirmed()).toEqual([]);
});

test('once one platform has counted that nobody needs a tick, a new audience asks for nothing', async () => {
  const audience = await open({ platforms: ['linkedin', 'meta'] });
  await audience.plan('linkedin', []);
  expect(await audience.unconfirmed()).toEqual([]);
});

test('a platform that was added asks for a first tick when nobody ever gave one', async () => {
  const audience = await open();
  await audience.plan('meta', [usNotice]);
  await audience.save({ platforms: ['meta', 'google_ads'] });
  expect(await audience.unconfirmed()).toEqual([
    { platform: 'meta', ...nobody, kept: 4 },
    { platform: 'google_ads', ...nobody, asks: 'first' },
  ]);
});

test('a check that only takes people out never asks again for a tick that was given', async () => {
  const audience = await open();
  const { audienceId, workspaceId } = audience;
  await audience.plan('meta', [agreement]);
  await pauseAudience(database, { workspaceId, audienceId, at });
  await audience.save({ ticks: { ...none, answers: [plugin] } });
  expect(await audience.unconfirmed()).toEqual([]);

  const [target] = await audience.listTargets();
  const targetId = target?.id ?? '';
  const planId = (await startRemovalPlan(database, targetId)) ?? '';
  const plan = { targetId, planId, leadCount: 5, listReadAt: new Date(Date.now() + 1000) };
  expect(await saveRemovalPlan(database, plan)).toBe(true);
  expect(await audience.unconfirmed()).toEqual([]);

  await audience.plan('meta', [{ ...agreement, leftOut: 1 }]);
  expect(await audience.unconfirmed()).toEqual([{ platform: 'meta', ...nobody, leftOut: 1 }]);
});

test('people whose answer nobody can confirm are counted alone, also after the tick', async () => {
  const audience = await open({ ticks: { ...none, answers: [plugin] } });
  await audience.plan('meta', [{ ...agreement, leftOut: 0, otherAnswers: 7, otherKept: 2 }]);
  const counted = [{ platform: 'meta', ...nobody, otherAnswers: 7, otherKept: 2 }];
  expect(await audience.unconfirmed()).toEqual(counted);
  await audience.save({ ticks: { ...none, answers: [plugin] } });
  expect(await audience.unconfirmed()).toEqual(counted);
});
