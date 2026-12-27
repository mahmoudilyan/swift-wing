import { and, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { deleteList, emptyDeletedValues, purgeLists, purgePeople } from '../src/index.ts';
import { indexWorkspaceChanges } from '../src/queries/index-changes.ts';
import {
  leadChanges,
  people,
  personKeys,
  sheetColumns,
  sheetRows,
  sheets,
} from '../src/schema/index.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { describePeople, savePage, startTestBuild } from './people-build.ts';
import { startRunningRun } from './running-run.ts';

const database = await openTestDatabase();
const longAgo = new Date('2026-10-01T00:00:00Z');
const before = new Date('2026-11-01T00:00:00Z');

function findSheet(sheetId: string) {
  return database.select({ id: sheets.id }).from(sheets).where(eq(sheets.id, sheetId));
}

test('purges lists deleted long ago, but none with a run that is still ending', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startTestBuild(database, { workspaceId });
  await savePage(database, buildId, describePeople(1, 3));
  const recent = await createLeadList(database, { workspaceId, leads: [{ name: 'Ada' }] });
  const run = await startRunningRun(database);
  for (const request of [{ workspaceId, sheetId: listId }, recent, run]) {
    await deleteList(database, request);
  }
  for (const sheetId of [listId, run.sheetId]) {
    await database.update(sheets).set({ deletedAt: longAgo }).where(eq(sheets.id, sheetId));
  }

  expect(await purgeLists(database, { before })).toBe(1);

  expect(await findSheet(listId)).toEqual([]);
  expect(await findSheet(recent.sheetId)).toHaveLength(1);
  expect(await findSheet(run.sheetId)).toHaveLength(1);
});

test('forgets people without leads', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, {
    workspaceId,
    leads: [
      { name: 'Ada', work_email: 'ada@acme.com' },
      { name: 'Bob', company: 'Birch' },
    ],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await list.remove(0);
  await indexWorkspaceChanges(database, { workspaceId });

  expect(await purgePeople(database)).toBeGreaterThanOrEqual(1);

  expect(await database.$count(people, eq(people.workspaceId, workspaceId))).toBe(1);
  expect(
    await database.select().from(personKeys).where(eq(personKeys.workspaceId, workspaceId)),
  ).toMatchObject([{ kind: 'name_company' }]);
});

test('empties deleted leads and columns after 30 days, and calls it no change', async () => {
  const workspaceId = await createWorkspace(database);
  const lead = { name: 'Ada', company: 'Acme', job_title: 'CEO' };
  const list = await createLeadList(database, { workspaceId, leads: [lead, lead, lead] });
  const { sheetId, rowIds } = list;
  const [oldRowId = '', recentRowId = '', liveRowId = ''] = rowIds;
  await list.remove(1);
  await database.update(sheetRows).set({ deletedAt: longAgo }).where(eq(sheetRows.id, oldRowId));
  await database
    .update(sheetColumns)
    .set({ deletedAt: longAgo })
    .where(and(eq(sheetColumns.sheetId, sheetId), eq(sheetColumns.field, 'company')));
  await indexWorkspaceChanges(database, { workspaceId });
  const readValues = async (rowId: string) => {
    const [row] = await database.select().from(sheetRows).where(eq(sheetRows.id, rowId));
    return row?.values;
  };

  expect(await emptyDeletedValues(database, { before })).toBe(3);

  expect(await readValues(oldRowId)).toEqual({});
  expect(await readValues(recentRowId)).toEqual({ 1: 'Ada', 3: 'CEO' });
  expect(await readValues(liveRowId)).toEqual({ 1: 'Ada', 3: 'CEO' });
  expect(await database.$count(leadChanges, eq(leadChanges.sheetId, sheetId))).toBe(0);
  expect(await emptyDeletedValues(database, { before })).toBe(0);
});
