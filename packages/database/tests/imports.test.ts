import { randomUUID } from 'node:crypto';
import { emptyLeadView } from '@swift-wing/shared';
import { asc, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  findImportResult,
  findLeftOutRows,
  forgetLeftOutRows,
  importLeads,
  listLeads,
} from '../src/index.ts';
import type { ImportRejection } from '../src/index.ts';
import {
  enrichedCells,
  events,
  importRejections,
  imports,
  sheetColumns,
  sheetRows,
  sheets,
  sheetStats,
} from '../src/schema/index.ts';
import { describeImport, importTestFile, nameAndCompany, toField, toRows } from './import-file.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const shownRejections = 100;

const tooShort: ImportRejection = {
  lineNumber: 9,
  original: ['Bob'],
  summary: 'Bob',
  reason: 'It has 1 value, but the header has 2.',
};

function readResult(workspaceId: string, importId: string) {
  return findImportResult(database, { workspaceId, importId, shownRejections });
}

function countListsOf(workspaceId: string) {
  return database.$count(sheets, eq(sheets.workspaceId, workspaceId));
}

function countRowsOf(sheetId: string) {
  return database.$count(sheetRows, eq(sheetRows.sheetId, sheetId));
}

test('puts Name first and the other columns in file order', async () => {
  const workspaceId = await createWorkspace(database);
  const { listId, importId } = await importTestFile(database, {
    workspaceId,
    name: 'Spring leads',
    fileColumns: ['Notes', 'Company', 'Name'],
    targets: [{ kind: 'new', name: 'Company size' }, toField('company_size'), toField('name')],
    rows: toRows([
      ['Large', '200', 'Judith Whitlock'],
      ['', '', 'Sanaa Rahimi'],
    ]),
    rejections: [tooShort],
  });

  expect(
    await database
      .select({ key: sheetColumns.key, name: sheetColumns.name, field: sheetColumns.field })
      .from(sheetColumns)
      .where(eq(sheetColumns.sheetId, listId))
      .orderBy(asc(sheetColumns.position)),
  ).toEqual([
    { key: 1, name: 'Name', field: 'name' },
    { key: 2, name: 'Company size', field: null },
    { key: 3, name: 'Company size 2', field: 'company_size' },
  ]);
  expect(await listRowsByField(database, listId)).toEqual([
    { name: 'Judith Whitlock', 'Company size': 'Large', company_size: '200' },
    { name: 'Sanaa Rahimi' },
  ]);
  expect(await readResult(workspaceId, importId)).toEqual({
    listId,
    listName: 'Spring leads',
    fileName: 'leads.csv',
    importedCount: 2,
    rejectedCount: 1,
    datedCount: 0,
    unreadDateCount: 0,
    unansweredCount: 0,
    refusedCount: 0,
    keptDateCount: 0,
    takenDateCount: 0,
    updatedCount: 0,
    canDownload: true,
    rejections: [{ lineNumber: 9, summary: 'Bob', reason: tooShort.reason }],
  });
  expect(await findLeftOutRows(database, { workspaceId, importId })).toEqual({
    fileName: 'leads.csv',
    columns: ['Notes', 'Company', 'Name'],
    rows: [['Bob', tooShort.reason]],
  });
  expect(
    await database.select().from(sheetStats).where(eq(sheetStats.sheetId, listId)),
  ).toMatchObject([{ leadCount: 2, emailCount: null }]);
  expect(await database.select().from(events).where(eq(events.sheetId, listId))).toMatchObject([
    { kind: 'lead_joined_list' },
  ]);
});

test('leaves out a person who is on an earlier line', async () => {
  const workspaceId = await createWorkspace(database);
  const { importId } = await importTestFile(database, {
    workspaceId,
    targets: [toField('name'), toField('company'), toField('linkedin_url')],
    rows: toRows([
      ['Ada Example', 'Acme GmbH', ''],
      ['ADA EXAMPLE', 'Acme', ''],
      ['Ada Example', 'Acme', 'linkedin.com/in/ada'],
      ['Bob', 'Acme', 'linkedin.com/in/bob'],
      ['Bob', 'Acme', 'linkedin.com/in/another-bob'],
    ]),
  });

  expect(await readResult(workspaceId, importId)).toMatchObject({
    importedCount: 3,
    rejections: [
      { lineNumber: 3, reason: 'Same person as line 2' },
      { lineNumber: 4, reason: 'Same person as line 2' },
    ],
  });
});

test('adds nobody when the same file goes into the list again', async () => {
  const workspaceId = await createWorkspace(database);
  const { listId } = await importTestFile(database, { workspaceId });

  const again = await importTestFile(database, { workspaceId, destination: { listId } });

  expect(await countRowsOf(listId)).toBe(2);
  expect(await readResult(workspaceId, again.importId)).toMatchObject({
    importedCount: 0,
    rejections: [
      { lineNumber: 2, reason: 'Already in this list' },
      { lineNumber: 3, reason: 'Already in this list' },
    ],
  });
});

test('adds new columns and rows at the end of an existing list', async () => {
  const list = await createLeadList(database, {
    workspaceId: await createWorkspace(database),
    fields: ['name', 'company'],
    leads: [{ name: 'Ada', company: 'Acme' }],
  });

  const imported = await importTestFile(database, {
    workspaceId: list.workspaceId,
    destination: { listId: list.sheetId },
    targets: [...nameAndCompany, { kind: 'new', name: 'Notes' }, toField('phone')],
    rows: toRows([['Bob', 'Birch', 'Met in May', '+49 30 1']]),
  });

  expect(imported.listId).toBe(list.sheetId);
  expect(await listRowsByField(database, list.sheetId)).toEqual([
    { name: 'Ada', company: 'Acme' },
    { name: 'Bob', company: 'Birch', Notes: 'Met in May', phone: '+49 30 1' },
  ]);
});

test('counts a value for an enrichment column as typed by the user', async () => {
  const { workspaceId, sheetId, emailColumnId } = await createSheetFixture(database, {
    rowCount: 1,
  });

  await importTestFile(database, {
    workspaceId,
    destination: { listId: sheetId },
    targets: [toField('company_domain'), toField('work_email')],
    rows: toRows([
      ['acme.com', 'ada@acme.com'],
      ['birch.com', ''],
    ]),
  });

  const cells = await database
    .select()
    .from(enrichedCells)
    .where(eq(enrichedCells.sheetId, sheetId));
  expect(cells).toMatchObject([{ columnId: emailColumnId, status: null, runId: null }]);
  expect(cells[0]?.editedAt).toBeInstanceOf(Date);
  expect(
    await database.select().from(sheetStats).where(eq(sheetStats.sheetId, sheetId)),
  ).toMatchObject([{ leadCount: 3, emailCount: 1 }]);
});

test('answers a repeated request with the first import, also when both arrive together', async () => {
  const workspaceId = await createWorkspace(database);
  const request = describeImport({ workspaceId });

  const results = await Promise.all(
    Array.from({ length: 5 }, () => importLeads(database, request)),
  );

  expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
  expect(await countListsOf(workspaceId)).toBe(1);
  const stranger = await createWorkspace(database);
  expect(await importLeads(database, { ...request, workspaceId: stranger })).toEqual({
    status: 'other_workspace',
  });
});

test('lets the second of two simultaneous imports see the people of the first', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, { workspaceId, leads: [] });
  const imported = await Promise.all(
    [1, 2, 3].map(() =>
      importTestFile(database, { workspaceId, destination: { listId: sheetId } }),
    ),
  );

  expect(await countRowsOf(sheetId)).toBe(2);
  const results = await Promise.all(
    imported.map(({ importId }) => readResult(workspaceId, importId)),
  );
  expect(results.map((result) => result?.importedCount).sort()).toEqual([0, 0, 2]);
});

test('refuses a list that is live, deleted, full or of somebody else', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createLeadList(database, { workspaceId, leads: [{ name: 'Ada' }] });
  const destination = { listId: list.sheetId };
  const send = (request: Partial<Parameters<typeof describeImport>[0]> = {}) =>
    importLeads(database, describeImport({ workspaceId, destination, ...request }));

  expect(await send({ workspaceId: await createWorkspace(database) })).toEqual({
    status: 'not_found',
  });
  expect(await send({ targets: [{ kind: 'column', columnId: randomUUID() }] })).toEqual({
    status: 'columns_changed',
  });
  const rows = Array.from({ length: 50_000 }, (_, index) => [`Lead ${String(index)}`, 'Acme']);
  expect(await send({ rows: toRows(rows) })).toEqual({ status: 'no_room', room: 49_999 });

  const rules = { kind: 'group' as const, id: 'top', match: 'all' as const, rules: [] };
  await database
    .update(sheets)
    .set({ isLive: true, source: 'leads', rules })
    .where(eq(sheets.id, list.sheetId));
  expect(await send()).toEqual({ status: 'live_list' });
  await database.update(sheets).set({ deletedAt: new Date() }).where(eq(sheets.id, list.sheetId));
  expect(await send()).toEqual({ status: 'not_found' });
  expect(await countRowsOf(list.sheetId)).toBe(1);
});

test('leaves nothing behind when an import fails', async () => {
  const workspaceId = await createWorkspace(database);
  const request = describeImport({ workspaceId, rejections: [tooShort, tooShort] });

  await expect(importLeads(database, request)).rejects.toThrow();
  expect(await countListsOf(workspaceId)).toBe(0);
});

test('keeps the order of 50,000 rows with 20 columns, and is done within 30 seconds', async () => {
  const workspaceId = await createWorkspace(database);
  const extra = Array.from({ length: 18 }, (_, index) => `Column ${String(index)}`);
  const rows = Array.from({ length: 50_000 }, (_, index) => [
    `Lead ${String(index + 1)}`,
    'Acme',
    ...extra,
  ]);
  const request = describeImport({
    workspaceId,
    targets: [...nameAndCompany, ...extra.map((name) => ({ kind: 'new' as const, name }))],
    rows: toRows(rows),
  });
  const started = Date.now();

  const result = await importLeads(database, request);

  expect(Date.now() - started).toBeLessThan(30_000);
  const sheetId = result.status === 'imported' ? result.listId : '';
  const list = { workspaceId, sheetId, view: emptyLeadView };
  const page = await listLeads(database, { ...list, offset: 49_900, limit: 100 });
  expect(page?.matchCount).toBe(50_000);
  expect(page?.leads.map(({ values }) => values['1'])).toEqual(
    rows.slice(-100).map(([name]) => name),
  );
});

test('shows an import only to its workspace', async () => {
  const workspaceId = await createWorkspace(database);
  const { importId } = await importTestFile(database, {
    workspaceId,
    rejections: [tooShort, { ...tooShort, lineNumber: 4 }],
  });
  const request = { workspaceId: await createWorkspace(database), importId };

  expect(await readResult(request.workspaceId, importId)).toBeUndefined();
  expect(await findLeftOutRows(database, request)).toBeUndefined();
  expect(
    await findImportResult(database, { workspaceId, importId, shownRejections: 1 }),
  ).toMatchObject({ rejectedCount: 2, rejections: [{ lineNumber: 4 }] });
});

test('forgets the left out rows of old imports', async () => {
  const workspaceId = await createWorkspace(database);
  const old = await importTestFile(database, { workspaceId, rejections: [tooShort] });
  const recent = await importTestFile(database, { workspaceId, rejections: [tooShort] });
  await database
    .update(imports)
    .set({ createdAt: new Date('2026-10-01T00:00:00Z') })
    .where(eq(imports.id, old.importId));

  expect(await forgetLeftOutRows(database, { before: new Date('2026-11-01T00:00:00Z') })).toBe(1);

  expect(await findLeftOutRows(database, { workspaceId, importId: old.importId })).toBe('gone');
  expect(await readResult(workspaceId, old.importId)).toMatchObject({ canDownload: false });
  expect(await readResult(workspaceId, recent.importId)).toMatchObject({ canDownload: true });
  expect(
    takeFirst(
      await database
        .select()
        .from(importRejections)
        .where(eq(importRejections.importId, old.importId)),
    ),
  ).toMatchObject({ summary: 'Bob', values: null });
});
