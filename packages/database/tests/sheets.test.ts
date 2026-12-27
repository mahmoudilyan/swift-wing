import { expect, test } from 'vitest';
import { createSheet, ensureWorkspace, findSheetPage } from '../src/index.ts';
import { sheets } from '../src/schema/index.ts';
import { importTestFile } from './import-file.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const missingSheetId = '0193b4c0-0000-7000-8000-000000000000';

let organizationCount = 0;

function createWorkspace() {
  organizationCount += 1;
  return ensureWorkspace(database, {
    clerkOrganizationId: `org_${organizationCount}`,
    monthlyAllowanceMicros: null,
  });
}

test('gives simultaneous first requests of an organization one workspace', async () => {
  const workspace = { clerkOrganizationId: 'org_shared', monthlyAllowanceMicros: 10_000_000 };
  const ids = await Promise.all(
    Array.from({ length: 20 }, () => ensureWorkspace(database, workspace)),
  );

  expect(new Set(ids).size).toBe(1);
});

test('creates an empty table', async () => {
  const workspaceId = await createWorkspace();
  const sheetId = await createSheet(database, { workspaceId, name: 'Prospects' });

  expect(await findSheetPage(database, { workspaceId, sheetId, page: 1, pageSize: 100 })).toEqual({
    id: sheetId,
    name: 'Prospects',
    columns: [],
    rows: [],
    rowCount: 0,
  });
});

test('hides a table from other workspaces and after deletion', async () => {
  const workspaceId = await createWorkspace();
  const otherWorkspaceId = await createWorkspace();
  const { listId: sheetId } = await importTestFile(database, { workspaceId, name: 'Spring leads' });
  const page = { page: 1, pageSize: 100 };

  for (const hidden of [
    { workspaceId: otherWorkspaceId, sheetId },
    { workspaceId, sheetId: missingSheetId },
  ]) {
    expect(await findSheetPage(database, { ...hidden, ...page })).toBeUndefined();
  }

  await database.update(sheets).set({ deletedAt: new Date() });
  expect(await findSheetPage(database, { workspaceId, sheetId, ...page })).toBeUndefined();
});
