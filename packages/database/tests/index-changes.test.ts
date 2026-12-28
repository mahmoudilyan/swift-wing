import { count, eq, sql } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import { hasLeadChanges, indexLeadChanges } from '../src/queries/index-changes.ts';
import { leadChanges, leads, sheets, sheetStats } from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

async function indexAll(onProgress?: () => void) {
  let rounds = 1;
  while ((await indexLeadChanges(database, { onProgress })).hasMore) {
    rounds += 1;
  }
  return rounds;
}

async function countLeads(sheetId: string) {
  return takeFirst(
    await database.select({ total: count() }).from(leads).where(eq(leads.sheetId, sheetId)),
  ).total;
}

async function readStats(sheetId: string) {
  return takeFirst(await database.select().from(sheetStats).where(eq(sheetStats.sheetId, sheetId)));
}

test('indexes a large list in steps, refreshes its numbers and forgets the changes', async () => {
  const list = await createLeadList(database, {
    workspaceId: await createWorkspace(database),
    leads: Array.from({ length: 4500 }, (_, index) => ({
      name: `Lead ${String(index)}`,
      company: 'Acme',
      work_email: index % 2 === 0 ? `lead-${String(index)}@acme.com` : 'n/a',
    })),
  });
  const onProgress = vi.fn();

  expect(await indexAll(onProgress)).toBe(1);

  expect(onProgress.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(await countLeads(list.sheetId)).toBe(4500);
  expect(await readStats(list.sheetId)).toMatchObject({ leadCount: 4500, emailCount: 2250 });
  expect(await hasLeadChanges(database)).toBe(false);
});

test('indexes only what changed, and moves Changed to the time of the change', async () => {
  const list = await createLeadList(database, {
    workspaceId: await createWorkspace(database),
    leads: [{ name: 'Ada' }, { name: 'Bob' }],
  });
  await indexAll();
  const before = await readStats(list.sheetId);

  await list.edit(0, { name: 'Ada Example' });
  await list.remove(1);
  const changedAt = takeFirst(
    await database.select({ at: sql`max(${leadChanges.changedAt})` }).from(leadChanges),
  ).at;
  await indexAll();

  expect(
    await database.select({ name: leads.name }).from(leads).where(eq(leads.sheetId, list.sheetId)),
  ).toEqual([{ name: 'Ada Example' }]);
  const after = await readStats(list.sheetId);
  expect(after.leadCount).toBe(1);
  expect(after.changedAt.getTime()).toBeGreaterThan(before.changedAt.getTime());
  expect(after.changedAt).toEqual(new Date(String(changedAt)));
});

test('takes the leads of a deleted list out, and brings them back with it', async () => {
  const list = await createLeadList(database, {
    workspaceId: await createWorkspace(database),
    leads: [{ name: 'Ada' }, { name: 'Bob' }],
  });
  await indexAll();

  await database.update(sheets).set({ deletedAt: new Date() }).where(eq(sheets.id, list.sheetId));
  await indexAll();
  expect(await countLeads(list.sheetId)).toBe(0);

  await database.update(sheets).set({ deletedAt: null }).where(eq(sheets.id, list.sheetId));
  await indexAll();
  expect(await countLeads(list.sheetId)).toBe(2);
});

test('forgets the changes of lists that are gone', async () => {
  await database
    .insert(leadChanges)
    .values({ sheetId: '0193b4c0-0000-7000-8000-000000000000', rowId: null });

  expect(await indexLeadChanges(database)).toEqual({ hasMore: false });
});

test('gives the same result when several workers index at once', async () => {
  const workspaceId = await createWorkspace(database);
  const people = Array.from({ length: 300 }, (_, index) => ({
    name: `Lead ${String(index)}`,
    work_email: `lead-${String(index)}@acme.com`,
  }));
  const lists = await Promise.all(
    [1, 2, 3].map(() => createLeadList(database, { workspaceId, leads: people })),
  );

  await Promise.all([1, 2, 3, 4].map(() => indexAll()));

  const [found] = await database
    .select({ leads: count(), people: sql`count(distinct ${leads.personId})`.mapWith(Number) })
    .from(leads)
    .where(eq(leads.workspaceId, workspaceId));
  expect(found).toEqual({ leads: 900, people: 300 });
  expect(await Promise.all(lists.map(({ sheetId }) => countLeads(sheetId)))).toEqual([
    300, 300, 300,
  ]);
});
