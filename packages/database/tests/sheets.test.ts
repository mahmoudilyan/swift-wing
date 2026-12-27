import { expect, test } from 'vitest';
import {
  createSheet,
  ensureWorkspace,
  findImportPage,
  findSheetPage,
  importSheet,
  listSheets,
} from '../src/index.ts';
import { sheets } from '../src/schema/index.ts';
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

const leads = {
  name: 'Spring leads',
  fileName: 'leads.csv',
  columns: ['Name', 'Company'],
  rows: [
    ['Judith Whitlock', 'Alder & Rowe'],
    ['Sanaa Rahimi', ''],
  ],
  rejections: [
    { lineNumber: 4, reason: 'It has 1 value, but the header has 2.' },
    { lineNumber: 9, reason: 'It has 3 values, but the header has 2.' },
  ],
};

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
  expect(
    await findImportPage(database, { workspaceId, sheetId, page: 1, pageSize: 100 }),
  ).toBeUndefined();
});

test('imports columns, rows and rejections', async () => {
  const workspaceId = await createWorkspace();
  const sheetId = await importSheet(database, { workspaceId, ...leads });

  expect(
    await findSheetPage(database, { workspaceId, sheetId, page: 1, pageSize: 100 }),
  ).toMatchObject({
    name: 'Spring leads',
    columns: [
      { key: 1, name: 'Name' },
      { key: 2, name: 'Company' },
    ],
    rows: [
      { values: { 1: 'Judith Whitlock', 2: 'Alder & Rowe' } },
      { values: { 1: 'Sanaa Rahimi' } },
    ],
    rowCount: 2,
  });
  expect(await findImportPage(database, { workspaceId, sheetId, page: 2, pageSize: 1 })).toEqual({
    sheetName: 'Spring leads',
    fileName: 'leads.csv',
    importedCount: 2,
    rejectedCount: 2,
    rejections: [leads.rejections[1]],
  });
});

test('keeps the order of a large import across pages', async () => {
  const workspaceId = await createWorkspace();
  const rows = Array.from({ length: 12_000 }, (_, index) => [`Lead ${index + 1}`]);
  const sheetId = await importSheet(database, {
    ...leads,
    workspaceId,
    columns: ['Name'],
    rows,
  });
  const page = await findSheetPage(database, { workspaceId, sheetId, page: 60, pageSize: 200 });

  expect(page?.rowCount).toBe(12_000);
  expect(page?.rows.map(({ values }) => values['1'])).toEqual(rows.slice(-200).flat());
});

test('leaves nothing behind when an import fails', async () => {
  const workspaceId = await createWorkspace();
  const [rejection] = leads.rejections;
  const repeatedLine = [rejection, rejection].filter((value) => value !== undefined);

  await expect(
    importSheet(database, { workspaceId, ...leads, rejections: repeatedLine }),
  ).rejects.toThrow();
  expect(await listSheets(database, workspaceId)).toEqual([]);
});

test('lists the tables of a workspace, newest first', async () => {
  const workspaceId = await createWorkspace();
  await createSheet(database, { workspaceId, name: 'Older' });
  await importSheet(database, { workspaceId, ...leads });

  expect(await listSheets(database, workspaceId)).toMatchObject([
    { name: 'Spring leads', rowCount: 2 },
    { name: 'Older', rowCount: 0 },
  ]);
});

test('hides a table from other workspaces and after deletion', async () => {
  const workspaceId = await createWorkspace();
  const otherWorkspaceId = await createWorkspace();
  const sheetId = await importSheet(database, { workspaceId, ...leads });
  const page = { page: 1, pageSize: 100 };

  expect(await listSheets(database, otherWorkspaceId)).toEqual([]);
  for (const hidden of [
    { workspaceId: otherWorkspaceId, sheetId },
    { workspaceId, sheetId: missingSheetId },
  ]) {
    expect(await findSheetPage(database, { ...hidden, ...page })).toBeUndefined();
    expect(await findImportPage(database, { ...hidden, ...page })).toBeUndefined();
  }

  await database.update(sheets).set({ deletedAt: new Date() });
  expect(await listSheets(database, workspaceId)).toEqual([]);
  expect(await findSheetPage(database, { workspaceId, sheetId, ...page })).toBeUndefined();
  expect(await findImportPage(database, { workspaceId, sheetId, ...page })).toBeUndefined();
});
