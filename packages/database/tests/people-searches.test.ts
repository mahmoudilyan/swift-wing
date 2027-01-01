import type { FoundPerson, RuleGroup } from '@swift-wing/shared';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addToDoNotContact,
  failPeopleSearch,
  finishPeopleSearch,
  purgePeopleSearches,
  readPeopleSearch,
  savePeopleCount,
  savePeopleSearch,
} from '../src/index.ts';
import { indexWorkspaceChanges } from '../src/queries/index-changes.ts';
import { peopleSearches } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { describePeople, peopleRules } from './people-build.ts';

const database = await openTestDatabase();

function searchFor(title: string): RuleGroup {
  return {
    ...peopleRules,
    rules: [
      { kind: 'rule', id: 'a', field: 'job_title', operator: 'any_of', values: [title, 'CTO'] },
    ],
  };
}

async function save(workspaceId: string, rules = peopleRules) {
  const result = await savePeopleSearch(database, { workspaceId, rules });
  if (result.status !== 'saved') {
    throw new Error(result.status);
  }
  return result;
}

function read(
  workspaceId: string,
  searchId: string,
  leaveOut = { leaveOutKnown: false, leaveOutDoNotContact: false },
) {
  return readPeopleSearch(database, { workspaceId, searchId, ...leaveOut });
}

function finish(searchId: string, people: FoundPerson[], matchCount = people.length) {
  return savePeopleCount(database, { searchId, matchCount, isExact: true, people });
}

function age(searchId: string, interval: string) {
  return database
    .update(peopleSearches)
    .set({ createdAt: sql`now() - ${interval}::interval` })
    .where(eq(peopleSearches.id, searchId));
}

test('answers with the first 14 people, without those to leave out', async () => {
  const workspaceId = await createWorkspace(database);
  const { searchId } = await save(workspaceId);
  expect(await read(workspaceId, searchId)).toEqual({ status: 'counting', id: searchId });

  await finish(searchId, describePeople(1, 20), 1864);
  const all = await read(workspaceId, searchId);
  expect(all).toMatchObject({ status: 'done', matchCount: 1864, isExact: true, advice: null });
  expect(all?.status === 'done' ? all.people : []).toEqual(
    describePeople(1, 14).map(({ name, jobTitle, company }) => ({ name, jobTitle, company })),
  );

  await createLeadList(database, {
    workspaceId,
    leads: [{ name: 'person 1', company: 'Company 1 AG' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'linkedin', key: 'person-2' }],
  });
  const left = await read(workspaceId, searchId, {
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
  });
  expect(left).toMatchObject({ matchCount: 1864 });
  expect(left?.status === 'done' ? left.people.map(({ name }) => name) : []).toEqual(
    describePeople(3, 16).map(({ name }) => name),
  );
});

test('reuses the same search, however its values are written, but never of others', async () => {
  const workspaceId = await createWorkspace(database);
  const first = await save(workspaceId, searchFor('CEO'));
  const again = {
    ...searchFor('ceo'),
    rules: searchFor('ceo').rules.map((rule) =>
      rule.kind === 'rule' ? { ...rule, values: rule.values.toReversed() } : rule,
    ),
  };

  expect(await save(workspaceId, again)).toEqual({ ...first, isNew: false });
  expect((await save(workspaceId, searchFor('CFO'))).isNew).toBe(true);
  expect((await save(await createWorkspace(database), searchFor('CEO'))).isNew).toBe(true);

  await finish(first.searchId, describePeople(1, 2));
  await age(first.searchId, '59 minutes');
  expect((await save(workspaceId, again)).searchId).toBe(first.searchId);
  await age(first.searchId, '61 minutes');
  expect((await save(workspaceId, again)).isNew).toBe(true);
});

test('starts one search for simultaneous equal requests', async () => {
  const workspaceId = await createWorkspace(database);

  const saved = await Promise.all([1, 2, 3, 4].map(() => save(workspaceId)));

  expect(new Set(saved.map(({ searchId }) => searchId)).size).toBe(1);
  expect(saved.filter(({ isNew }) => isNew)).toHaveLength(1);
});

test('gives up on a search that nobody counted, and counts it anew', async () => {
  const workspaceId = await createWorkspace(database);
  const { searchId } = await save(workspaceId);
  await age(searchId, '91 seconds');

  expect(await read(workspaceId, searchId)).toEqual({ status: 'failed', id: searchId });
  await finish(searchId, describePeople(1, 2));
  expect(await read(workspaceId, searchId)).toMatchObject({ status: 'failed' });
  expect((await save(workspaceId)).isNew).toBe(true);
});

test('waits for the advice when nobody matches', async () => {
  const workspaceId = await createWorkspace(database);
  const { searchId } = await save(workspaceId);

  await finish(searchId, []);
  expect(await read(workspaceId, searchId)).toMatchObject({ status: 'counting' });
  await finishPeopleSearch(database, { searchId, advice: { kind: 'only_rule' } });
  await failPeopleSearch(database, searchId);

  expect(await read(workspaceId, searchId)).toEqual({
    status: 'done',
    id: searchId,
    matchCount: 0,
    companyCount: null,
    isExact: true,
    people: [],
    advice: { kind: 'only_rule' },
  });
});

test('takes at most 30 new searches a minute from a workspace', async () => {
  const workspaceId = await createWorkspace(database);
  await Promise.all(
    Array.from({ length: 30 }, (_, index) => save(workspaceId, searchFor(String(index)))),
  );

  expect(await savePeopleSearch(database, { workspaceId, rules: searchFor('CEO') })).toEqual({
    status: 'too_many',
  });
  expect((await save(workspaceId, searchFor('7'))).isNew).toBe(false);
  expect((await save(await createWorkspace(database), searchFor('CEO'))).isNew).toBe(true);
});

test('hides a search from other workspaces, and deletes it after a day', async () => {
  const workspaceId = await createWorkspace(database);
  const old = await save(workspaceId);
  expect(await read(await createWorkspace(database), old.searchId)).toBeUndefined();
  const recent = await save(workspaceId, searchFor('CEO'));
  await age(old.searchId, '25 hours');

  const before = new Date(Date.now() - 24 * 60 * 60 * 1000);
  expect(await purgePeopleSearches(database, { before })).toBe(1);

  expect(await read(workspaceId, old.searchId)).toBeUndefined();
  expect(await read(workspaceId, recent.searchId)).toBeDefined();
});
