import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  closeToolSearch,
  findKnownTools,
  findToolCompanyCount,
  mayAskAboutTools,
  openToolSearch,
  purgeToolSearches,
  readToolSearch,
  saveToolCompanyCount,
  sumSearchCosts,
} from '../src/index.ts';
import { toolCompanyCounts, toolSearches, workspaces } from '../src/schema/index.ts';
import { createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const clay = { name: 'Clay', slug: 'clay', companyCount: 6012 };
const question = { tools: ['Clay'], countryCodes: ['AE', 'SA'], domains: [], employees: {} };

function age(text: string, interval: string) {
  return database
    .update(toolSearches)
    .set({ askedAt: sql`now() - ${interval}::interval` })
    .where(eq(toolSearches.text, text));
}

function ageCounts(workspaceId: string, interval: string) {
  return database
    .update(toolCompanyCounts)
    .set({ askedAt: sql`now() - ${interval}::interval` })
    .where(eq(toolCompanyCounts.workspaceId, workspaceId));
}

test('asks about a text once, and remembers the tools for a week', async () => {
  const search = await openToolSearch(database, 'cla');
  expect(search).toEqual({ text: 'cla', attempt: 1 });
  expect(await openToolSearch(database, 'cla')).toEqual(search);
  expect(await readToolSearch(database, 'cla')).toEqual({ status: 'counting' });
  expect(await findKnownTools(database, 'cla')).toBeUndefined();

  const small = { ...clay, slug: 'clay-2', companyCount: 3 };
  await closeToolSearch(database, { ...search, tools: [small, clay] });

  expect(await readToolSearch(database, 'cla')).toEqual({
    status: 'done',
    tools: [{ name: 'Clay', companyCount: 6012 }],
  });
  expect(await findKnownTools(database, 'cla')).toEqual([small, clay]);
  await age('cla', '6 days');
  expect(await openToolSearch(database, 'cla')).toEqual(search);
  await age('cla', '8 days');
  expect(await findKnownTools(database, 'cla')).toBeUndefined();
  expect(await openToolSearch(database, 'cla')).toEqual({ text: 'cla', attempt: 2 });
});

test('starts again after a failure or silence, and ignores the late answer', async () => {
  const first = await openToolSearch(database, 'notion');
  await closeToolSearch(database, { ...first, tools: null });
  expect(await readToolSearch(database, 'notion')).toEqual({ status: 'failed' });

  const second = await openToolSearch(database, 'notion');
  expect(second.attempt).toBe(2);
  await age('notion', '31 seconds');
  expect((await openToolSearch(database, 'notion')).attempt).toBe(3);
  await closeToolSearch(database, { ...second, tools: [clay] });

  expect(await readToolSearch(database, 'notion')).toEqual({ status: 'counting' });
  expect(await readToolSearch(database, 'never asked')).toBeUndefined();
});

test('pays for the same companies once a week, for every workspace together', async () => {
  const workspaceId = await createWorkspace(database);
  const other = await createWorkspace(database);
  const found = { workspaceId, total: 115, domains: ['acme.example'], costMicros: 27_000 };
  expect(await findToolCompanyCount(database, question)).toBeUndefined();

  await saveToolCompanyCount(database, question, found);

  const same = { ...question, tools: ['clay ', 'CLAY'] };
  expect(await findToolCompanyCount(database, same)).toEqual({
    total: 115,
    domains: ['acme.example'],
  });
  expect(
    await findToolCompanyCount(database, { ...question, countryCodes: ['AE'] }),
  ).toBeUndefined();
  expect(
    await findToolCompanyCount(database, { ...question, employees: { min: 50 } }),
  ).toBeUndefined();

  await ageCounts(workspaceId, '8 days');
  expect(await findToolCompanyCount(database, question)).toBeUndefined();
  await saveToolCompanyCount(database, question, { ...found, workspaceId: other, total: 120 });
  expect(await findToolCompanyCount(database, question)).toMatchObject({ total: 120 });
});

test('lets a workspace ask twenty new questions a day, and repeat the known ones', async () => {
  const workspaceId = await createWorkspace(database);
  const ask = (name: string) => ({ ...question, tools: [name] });
  for (let index = 0; index < 20; index += 1) {
    expect(await mayAskAboutTools(database, { question: ask(`T${index}`), workspaceId })).toBe(
      true,
    );
    await saveToolCompanyCount(database, ask(`T${index}`), {
      ...{ workspaceId, total: 1, domains: [] },
      costMicros: 27_000,
    });
  }
  const mayAsk = (name: string, asker = workspaceId) =>
    mayAskAboutTools(database, { question: ask(name), workspaceId: asker });

  expect(await mayAsk('T20')).toBe(false);
  expect(await mayAsk('T3')).toBe(true);
  expect(await mayAsk('T20', await createWorkspace(database))).toBe(true);
  await ageCounts(workspaceId, '25 hours');
  expect(await mayAsk('T20')).toBe(true);
});

test('counts what the questions cost us, also after the workspace is gone', async () => {
  const workspaceId = await createWorkspace(database);
  const mine = { ...question, tools: ['Costly'] };
  const found = { workspaceId, total: 1, domains: [], costMicros: 27_000 };
  await saveToolCompanyCount(database, mine, found);
  const day = { from: new Date(Date.now() - 60_000), to: new Date(Date.now() + 60_000) };

  expect(await sumSearchCosts(database, day)).toContainEqual({ workspaceId, micros: 27_000 });
  await database.delete(workspaces).where(eq(workspaces.id, workspaceId));
  const costs = await sumSearchCosts(database, day);
  expect(costs.every((cost) => typeof cost.workspaceId === 'string')).toBe(true);
  expect(await findToolCompanyCount(database, mine)).toMatchObject({ total: 1 });
});

test('forgets old questions', async () => {
  const workspaceId = await createWorkspace(database);
  const mine = { ...question, tools: ['Old'] };
  await openToolSearch(database, 'old');
  await saveToolCompanyCount(database, mine, {
    ...{ workspaceId, total: 1, domains: [] },
    costMicros: 27_000,
  });
  await purgeToolSearches(database, { before: new Date(Date.now() - 60_000) });
  expect(await findToolCompanyCount(database, mine)).toBeDefined();

  await purgeToolSearches(database, { before: new Date(Date.now() + 60_000) });

  expect(await findToolCompanyCount(database, mine)).toBeUndefined();
  expect(await readToolSearch(database, 'old')).toBeUndefined();
});
