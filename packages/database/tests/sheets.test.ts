import { emptyLeadView } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import { createSheet, ensureWorkspace, findListHead, listLeads } from '../src/index.ts';
import { sheets } from '../src/schema/index.ts';
import { importTestFile } from './import-file.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();
const firstPage = { view: emptyLeadView, offset: 0, limit: 100 };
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

  expect(await findListHead(database, { workspaceId, sheetId })).toMatchObject({
    id: sheetId,
    name: 'Prospects',
    columns: [],
    leadCount: 0,
  });
  expect(await listLeads(database, { workspaceId, sheetId, ...firstPage })).toEqual({
    leads: [],
    matchCount: 0,
  });
});

test('hides a table from other workspaces and after deletion', async () => {
  const workspaceId = await createWorkspace();
  const otherWorkspaceId = await createWorkspace();
  const { listId: sheetId } = await importTestFile(database, { workspaceId, name: 'Spring leads' });
  for (const hidden of [
    { workspaceId: otherWorkspaceId, sheetId },
    { workspaceId, sheetId: missingSheetId },
  ]) {
    expect(await findListHead(database, hidden)).toBeUndefined();
    expect(await listLeads(database, { ...hidden, ...firstPage })).toBeUndefined();
  }

  await database.update(sheets).set({ deletedAt: new Date() });
  expect(await findListHead(database, { workspaceId, sheetId })).toBeUndefined();
  expect(await listLeads(database, { workspaceId, sheetId, ...firstPage })).toBeUndefined();
});
