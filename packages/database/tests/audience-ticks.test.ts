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
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, { workspaceId, name: 'Buyers', leads: [] });
  for (const platform of platformsSetUp) {
    await database.insert(connections).values({ ...newConnection(workspaceId), platform });
  }
  const saved = {
    ...{ workspaceId, name: 'Buyers', platforms: ['meta' as const], match: byEmail, at },
    ...{ person: { userId: 'user_1', userName: 'Ines Falk' }, ticks: none },
  };
  const created = await createAudience(database, {
    ...{ ...saved, ...change, companyCountries: ['US'], sheetId },
    ...{ requestId: randomUUID(), dailyMinute: 360, nextCheckAt: at },
  });
  if (created.status !== 'created') throw new Error(created.status);
  const { audienceId } = created;
  const listTargets = () =>
    database
      .select()
      .from(audienceTargets)
      .where(eq(audienceTargets.audienceId, audienceId))
      .orderBy(asc(audienceTargets.id));
  return {
    ...{ audienceId, sheetId, workspaceId, listTargets },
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
          listReadAt: new Date(),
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
      ...{ ...stored, kind: 'google_first_party', answers: [] },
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

const agreement = { kind: 'agreement', needed: 5, leftOut: 3, kept: 0 } as const;
const usNotice = { kind: 'us_notice', needed: 4, leftOut: 0, kept: 4 } as const;
const google = { kind: 'google_first_party', needed: 9, leftOut: 3, kept: 4 } as const;
const nobody = { leftOut: 0, kept: 0 };

test('the page asks while the last plan left people out, also when paused or without a list', async () => {
  const audience = await open({ platforms: ['meta', 'google_ads'] });
  const { audienceId, sheetId, workspaceId } = audience;
  expect(await audience.unconfirmed()).toEqual([]);

  await audience.plan('meta', [agreement, usNotice]);
  await audience.plan('google_ads', [google, agreement, usNotice]);
  const asked = [
    { platform: 'meta', leftOut: 3, kept: 4 },
    { platform: 'google_ads', leftOut: 3, kept: 4 },
  ];
  expect(await audience.unconfirmed()).toEqual(asked);

  await pauseAudience(database, { workspaceId, audienceId, at });
  expect(await audience.unconfirmed()).toEqual(asked);
  await database.update(sheets).set({ deletedAt: at }).where(eq(sheets.id, sheetId));
  await database.update(audiences).set({ sheetId: null }).where(eq(audiences.id, audienceId));
  expect(await audience.unconfirmed()).toEqual([]);
  const leads = [{ work_email: 'ada@shop.example' }];
  const { rowIds } = await createLeadList(database, { workspaceId, name: 'Others', leads });
  const added = { workspaceId, audienceId, rowId: rowIds[0] ?? '', workflowId: randomUUID() };
  await database.transaction((transaction) => addAudienceMember(transaction, added));
  expect(await audience.unconfirmed()).toEqual(asked);

  await audience.save({
    ...{ platforms: ['meta', 'google_ads'], ticks: { ...none, answers: [plugin], google: true } },
  });
  expect(await audience.unconfirmed()).toEqual([
    { platform: 'meta', leftOut: 0, kept: 4 },
    { platform: 'google_ads', leftOut: 0, kept: 4 },
  ]);
  await audience.save({
    ...{ platforms: ['meta', 'google_ads'], ticks: { ...none, usNotice: true } },
  });
  expect(await audience.unconfirmed()).toEqual([]);

  await audience.plan('meta', [{ ...agreement, leftOut: 1 }]);
  expect(await audience.unconfirmed()).toEqual([{ platform: 'meta', leftOut: 1, kept: 0 }]);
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
  expect(await audience.unconfirmed()).toEqual([{ platform: 'linkedin', ...nobody }]);
  await audience.save({ platforms: ['meta'] });
  expect(await audience.unconfirmed()).toEqual([]);
  await audience.save({ match: byBoth });
  expect(await audience.unconfirmed()).toEqual([{ platform: 'meta', ...nobody }]);
  await audience.save({ match: byBoth, ticks });
  expect(await audience.unconfirmed()).toEqual([]);
});

test('an older tick that nobody needs any more asks for nothing', async () => {
  const audience = await open({ ticks: { ...none, answers: [plugin], usNotice: true } });
  await audience.plan('meta', [{ ...usNotice, kept: 0 }]);
  await audience.save({ match: byBoth, ticks: { ...none, usNotice: true } });
  expect(await audience.unconfirmed()).toEqual([]);
});
