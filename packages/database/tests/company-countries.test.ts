import { asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  answerCompanyCountries,
  listOpenTargets,
  pauseAudience,
  readCompanyAnswer,
  readCompanyCountries,
  saveCompanyCountries,
} from '../src/index.ts';
import { audiences, audienceTargets, companyCountries } from '../src/schema/index.ts';
import { createAudience, createLinkedAudience } from './audience-fixture.ts';
import { createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const person = { userId: 'user_1', userName: 'Ines Falk' };
const at = new Date('2026-12-15T12:00:00Z');

type Change = { countries: string[]; person?: typeof person; at?: Date };

function save(workspaceId: string, change: Change) {
  return database.transaction((transaction) =>
    saveCompanyCountries(transaction, { workspaceId, person, at, ...change }),
  );
}

function listAnswers(workspaceId: string) {
  return database
    .select()
    .from(companyCountries)
    .where(eq(companyCountries.workspaceId, workspaceId))
    .orderBy(asc(companyCountries.id));
}

async function readTarget(targetId: string) {
  return takeFirst(
    await database
      .select({
        requested: audienceTargets.requestedRevision,
        synced: audienceTargets.syncedRevision,
        kind: audienceTargets.requestedKind,
      })
      .from(audienceTargets)
      .where(eq(audienceTargets.id, targetId)),
  );
}

async function createSyncedAudience() {
  const audience = await createLinkedAudience(database);
  await database
    .update(audienceTargets)
    .set({ syncedRevision: 1, requestedKind: 'change', listReadAt: at })
    .where(eq(audienceTargets.id, audience.targetId));
  return audience;
}

test('the newest answer counts, and the earlier ones stay with person and time', async () => {
  const workspaceId = await createWorkspace(database);
  const stranger = await createWorkspace(database);
  expect(await readCompanyCountries(database, workspaceId)).toBeNull();
  const later = new Date('2026-12-16T12:00:00Z');
  const other = { userId: 'user_2', userName: 'Tom Fox' };

  expect(await save(workspaceId, { countries: ['us'] })).toEqual({ previous: null });
  const changed = await save(workspaceId, {
    ...{ countries: ['US', 'SA', 'us'], at: later, person: other },
  });

  expect(changed).toEqual({ previous: ['US'] });
  expect(await readCompanyCountries(database, workspaceId)).toEqual(['SA', 'US']);
  expect(await readCompanyCountries(database, stranger)).toBeNull();
  expect(await listAnswers(workspaceId)).toMatchObject([
    { countries: ['US'], givenBy: 'user_1', givenByName: 'Ines Falk', givenAt: at },
    { countries: ['SA', 'US'], givenBy: 'user_2', givenByName: 'Tom Fox', givenAt: later },
  ]);
});

test.each([[[]], [['US', 'XX']], [['Germany']], [['']]])(
  'refuses %j and keeps the answer that is there',
  async (countries) => {
    const { targetId, workspaceId } = await createSyncedAudience();
    await save(workspaceId, { countries: ['DE'] });
    const before = await readTarget(targetId);

    await expect(save(workspaceId, { countries })).rejects.toThrow(/Choose/);

    expect(await readCompanyCountries(database, workspaceId)).toEqual(['DE']);
    expect(await readTarget(targetId)).toEqual(before);
  },
);

test('a change asks every audience of the workspace for the daily check, and no other one', async () => {
  const mine = await createSyncedAudience();
  const second = await createAudience(database, mine.workspaceId, mine.sheetId);
  const removed = await createAudience(database, mine.workspaceId, mine.sheetId);
  await database
    .update(audienceTargets)
    .set({ removedAt: at })
    .where(eq(audienceTargets.id, removed.targetId));
  const theirs = await createSyncedAudience();
  await pauseAudience(database, { ...second, workspaceId: mine.workspaceId, at });
  const clock = { at, platformsSetUp: ['linkedin'] as const };
  expect(await listOpenTargets(database, clock)).not.toContain(mine.targetId);

  await save(mine.workspaceId, { countries: ['US'] });

  expect(await readTarget(mine.targetId)).toEqual({ requested: 2, synced: 1, kind: 'daily' });
  expect(await readTarget(second.targetId)).toEqual({ requested: 2, synced: 0, kind: 'first' });
  expect(await readTarget(removed.targetId)).toMatchObject({ requested: 1 });
  expect(await readTarget(theirs.targetId)).toEqual({ requested: 1, synced: 1, kind: 'change' });
  const open = await listOpenTargets(database, clock);
  expect(open).toContain(mine.targetId);
  expect(open).not.toContain(second.targetId);
});

test('the same answer again is no change', async () => {
  const { targetId, workspaceId } = await createSyncedAudience();
  await save(workspaceId, { countries: ['US', 'DE'] });

  expect(await save(workspaceId, { countries: ['DE', 'US'] })).toEqual({ previous: ['DE', 'US'] });

  expect(await listAnswers(workspaceId)).toHaveLength(1);
  expect(await readTarget(targetId)).toMatchObject({ requested: 2 });
});

test('people who save at the same time each see the answer before theirs', async () => {
  const { targetId, workspaceId } = await createSyncedAudience();
  const codes = ['AE', 'BH', 'DE', 'EG', 'FR', 'GB', 'JO', 'KW', 'SA', 'US'];

  const saved = await Promise.all(
    codes.map((code, index) =>
      save(workspaceId, {
        countries: [code],
        at: new Date(at.getTime() - index * 60_000),
      }).then(({ previous }) => ({ previous, code })),
    ),
  );

  const answers = await listAnswers(workspaceId);
  const order = answers.map(({ countries }) => countries[0]);
  expect(order.toSorted()).toEqual(codes);
  expect(await readCompanyCountries(database, workspaceId)).toEqual(answers.at(-1)?.countries);
  expect(
    order.map((code) => saved.find((one) => one.code === code)?.previous?.[0] ?? null),
  ).toEqual([null, ...order.slice(0, -1)]);
  expect(await readTarget(targetId)).toMatchObject({ requested: 11 });
});

test('a deleted audience is not asked', async () => {
  const { audienceId, targetId, workspaceId } = await createSyncedAudience();
  await database.update(audiences).set({ deletedAt: at }).where(eq(audiences.id, audienceId));

  await save(workspaceId, { countries: ['US'] });

  expect(await readTarget(targetId)).toMatchObject({ requested: 1 });
});

function answer(
  workspaceId: string,
  change: { countries: string[]; previous: string[] | null; isAdmin?: boolean },
) {
  return answerCompanyCountries(database, { workspaceId, person, at, isAdmin: false, ...change });
}

test('any member gives the first answer, and only an admin changes it', async () => {
  const workspaceId = await createWorkspace(database);
  expect(await readCompanyAnswer(database, workspaceId)).toBeNull();

  expect(await answer(workspaceId, { countries: ['SA', 'DE'], previous: null })).toEqual({
    status: 'saved',
  });
  expect(await readCompanyAnswer(database, workspaceId)).toEqual({
    countries: ['DE', 'SA'],
    givenByName: 'Ines Falk',
    givenAt: at,
  });

  const change = { countries: ['US'], previous: ['DE', 'SA'] };
  expect(await answer(workspaceId, change)).toEqual({
    status: 'admin_only',
    stored: ['DE', 'SA'],
  });
  expect(await listAnswers(workspaceId)).toHaveLength(1);

  expect(await answer(workspaceId, { ...change, isAdmin: true })).toEqual({ status: 'saved' });
  expect(await readCompanyCountries(database, workspaceId)).toEqual(['US']);
  expect(await listAnswers(workspaceId)).toHaveLength(2);
});

test('an admin who saw an older answer does not overwrite the newer one', async () => {
  const workspaceId = await createWorkspace(database);
  await save(workspaceId, { countries: ['DE'] });
  const late = { countries: ['US'], isAdmin: true };

  for (const previous of [null, ['FR']]) {
    expect(await answer(workspaceId, { ...late, previous })).toEqual({
      status: 'answered_meanwhile',
      stored: ['DE'],
    });
  }

  expect(await listAnswers(workspaceId)).toHaveLength(1);
  expect(await answer(workspaceId, { countries: ['DE'], previous: null })).toEqual({
    status: 'saved',
  });
  expect(await listAnswers(workspaceId)).toHaveLength(1);
});

test('of two first answers at the same time only one is stored', async () => {
  const workspaceId = await createWorkspace(database);

  const answers = await Promise.all(
    ['AE', 'DE', 'FR', 'US'].map((code) =>
      answer(workspaceId, { countries: [code], previous: null, isAdmin: code === 'US' }),
    ),
  );

  expect(answers.filter(({ status }) => status === 'saved')).toHaveLength(1);
  const stored = await readCompanyCountries(database, workspaceId);
  const refused = answers.filter(({ status }) => status !== 'saved');
  expect(refused.map((one) => 'stored' in one && one.stored)).toEqual([stored, stored, stored]);
  expect(await listAnswers(workspaceId)).toHaveLength(1);
});
