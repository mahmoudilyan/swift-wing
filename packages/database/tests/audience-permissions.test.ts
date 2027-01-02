import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  beginSync,
  claimDataSource,
  deleteAudience,
  mayAdd,
  mayRemove,
  pauseAudience,
  readConfirmed,
  readTarget,
  saveCompanyCountries,
} from '../src/index.ts';
import {
  audiencePermissions,
  audiences,
  audienceTargets,
  companyCountries,
  connections,
  dataSource,
  sheets,
} from '../src/schema/index.ts';
import { createLinkedAudience } from './audience-fixture.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const at = new Date('2026-08-01T10:00:00Z');
const platformsSetUp = ['linkedin', 'meta', 'google_ads'] as const;
const nobody = { answers: new Set(), hasUsNotice: false };
type Platform = 'google_ads' | 'linkedin' | 'meta';
type Tick = Partial<typeof audiencePermissions.$inferInsert>;

async function open(platform: Platform = 'meta') {
  const audience = await createLinkedAudience(database);
  const { audienceId, sheetId, targetId, workspaceId } = audience;
  await database.update(audienceTargets).set({ platform }).where(eq(audienceTargets.id, targetId));
  await database
    .update(connections)
    .set({ platform })
    .where(eq(connections.workspaceId, workspaceId));
  await database.delete(audiencePermissions).where(eq(audiencePermissions.audienceId, audienceId));
  const person = { userId: 'user_1', userName: 'Ada' };
  await database.transaction((transaction) =>
    saveCompanyCountries(transaction, { workspaceId, countries: ['US'], person, at }),
  );
  const read = async () => {
    const target = await readTarget(database, targetId);
    if (target === undefined) throw new Error('No target');
    return target;
  };
  return {
    ...{ audienceId, sheetId, targetId, workspaceId },
    tick: (tick: Tick) =>
      database.insert(audiencePermissions).values({
        ...{ workspaceId, audienceId, audienceName: 'Buyers', kind: 'agreement', wording: 'Yes' },
        ...{ platforms: [platform], matchedBy: ['email'], givenBy: 'user_1', givenByName: 'Ada' },
        ...tick,
      }),
    change: (change: Partial<typeof audiences.$inferInsert>) =>
      database.update(audiences).set(change).where(eq(audiences.id, audienceId)),
    confirmed: async () => readConfirmed(database, await read()),
    may: async (setUp: readonly Platform[] = platformsSetUp) => {
      const target = await read();
      return [await mayRemove(database, target, setUp), await mayAdd(database, target, setUp)];
    },
  };
}

test('the ticks hold for their audience, platform and ways only', async () => {
  const audience = await open();
  const answers = ['Tick box', 'On paper'];
  expect(await audience.confirmed()).toEqual(nobody);
  await audience.tick({ kind: 'ads_use' });
  await audience.tick({ kind: 'google_first_party' });
  expect(await audience.confirmed()).toEqual(nobody);

  await audience.tick({ answers });
  expect(await audience.confirmed()).toEqual({ answers: new Set(answers), hasUsNotice: false });
  await audience.tick({ kind: 'us_notice' });
  expect(await audience.confirmed()).toEqual({ answers: new Set(answers), hasUsNotice: true });

  await audience.change({ matchesName: true });
  expect(await audience.confirmed()).toEqual({ answers: new Set(answers), hasUsNotice: true });
  await audience.change({ matchesPhone: true });
  expect(await audience.confirmed()).toEqual(nobody);

  const other = await open();
  expect(await other.confirmed()).toEqual(nobody);
  await other.tick({ answers, platforms: ['linkedin', 'google_ads'] });
  expect(await other.confirmed()).toEqual(nobody);
});

test('the newest tick of a kind replaces the ones before, also when it covers less', async () => {
  const audience = await open();
  const second = new Date(at.getTime() + 1000);
  await audience.tick({ answers: ['On paper'], givenAt: second });
  await audience.tick({ answers: ['Tick box', 'On paper'], givenAt: at });
  await audience.tick({ kind: 'us_notice', givenAt: at });
  expect(await audience.confirmed()).toEqual({
    answers: new Set(['On paper']),
    hasUsNotice: true,
  });

  await audience.tick({ answers: ['On paper'], givenAt: second, platforms: ['linkedin'] });
  expect(await audience.confirmed()).toEqual({ answers: new Set(), hasUsNotice: true });
});

test('additions need the countries of the company, a list and an audience that is not paused', async () => {
  const audience = await open();
  const { audienceId, sheetId, workspaceId } = audience;
  expect(await audience.may()).toEqual([true, true]);

  await pauseAudience(database, { workspaceId, audienceId, at });
  expect(await audience.may()).toEqual([true, false]);
  await audience.change({ pausedAt: null });
  await database.update(sheets).set({ deletedAt: at }).where(eq(sheets.id, sheetId));
  expect(await audience.may()).toEqual([true, false]);
  await database.update(sheets).set({ deletedAt: null }).where(eq(sheets.id, sheetId));
  await database.delete(companyCountries).where(eq(companyCountries.workspaceId, workspaceId));
  expect(await audience.may()).toEqual([true, false]);
});

test('additions at Google need its own tick, for these ways', async () => {
  const audience = await open('google_ads');
  await audience.tick({ kind: 'ads_use' });
  await audience.tick({ kind: 'agreement', answers: ['Tick box'] });
  await audience.tick({ kind: 'us_notice' });
  expect(await audience.may()).toEqual([true, false]);
  await audience.tick({ kind: 'google_first_party' });
  expect(await audience.may()).toEqual([true, true]);
  await audience.change({ matchesPhone: true });
  expect(await audience.may()).toEqual([true, false]);
});

test('nothing goes out for a stopped account, a deleted audience or sample data', async () => {
  const audience = await open();
  const { audienceId, workspaceId } = audience;
  expect(await audience.may(['linkedin'])).toEqual([false, false]);
  const setStatus = (status: 'connected' | 'signed_out') =>
    database
      .update(connections)
      .set({ status, signedOutAt: status === 'connected' ? null : at })
      .where(eq(connections.workspaceId, workspaceId));
  await setStatus('signed_out');
  expect(await audience.may()).toEqual([false, false]);
  await setStatus('connected');

  await claimDataSource(database, { mode: 'sample', at });
  try {
    expect(await audience.may()).toEqual([false, false]);
  } finally {
    await database.delete(dataSource);
  }

  await deleteAudience(database, { workspaceId, audienceId, at });
  expect(await audience.may()).toEqual([false, false]);
});

test('a missing tick or country does not stop a sync, because people may have to leave', async () => {
  const { targetId, workspaceId } = await open('google_ads');
  await database.delete(companyCountries).where(eq(companyCountries.workspaceId, workspaceId));
  expect(await beginSync(database, { targetId, platformsSetUp, at: new Date() })).toMatchObject({
    status: 'sync',
  });
});
