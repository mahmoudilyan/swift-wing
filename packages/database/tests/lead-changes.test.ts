import { asc, eq, inArray } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  enrichedCells,
  leadChanges,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
} from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

type Fixture = Awaited<ReturnType<typeof createSheetFixture>>;

function forgetChanges(sheetId: string) {
  return database.delete(leadChanges).where(eq(leadChanges.sheetId, sheetId));
}

async function listChanges(sheetId: string) {
  const changes = await database
    .select({ rowId: leadChanges.rowId })
    .from(leadChanges)
    .where(eq(leadChanges.sheetId, sheetId))
    .orderBy(asc(leadChanges.id));
  return changes.map(({ rowId }) => rowId);
}

async function createIndexedSheet(rowCount = 3) {
  const fixture = await createSheetFixture(database, { rowCount });
  await forgetChanges(fixture.sheetId);
  return fixture;
}

function emailCell({ sheetId, emailColumnId }: Fixture, rowId: string) {
  return { sheetId, rowId, columnId: emailColumnId };
}

test('records every new row and new field columns once', async () => {
  const { sheetId, rowIds } = await createSheetFixture(database, { rowCount: 3 });

  const changes = await listChanges(sheetId);

  expect(changes.filter((rowId) => rowId === null)).toHaveLength(1);
  expect(changes.filter((rowId) => rowId !== null).sort()).toEqual([...rowIds].sort());
});

test('records only the rows whose values changed', async () => {
  const { sheetId, rowIds } = await createIndexedSheet();
  const rowId = takeFirst(rowIds);
  await database
    .update(sheetRows)
    .set({ values: { 2: 'new.com' } })
    .where(eq(sheetRows.id, rowId));
  await forgetChanges(sheetId);

  await database
    .update(sheetRows)
    .set({ values: { 2: 'new.com' }, updatedAt: new Date() })
    .where(eq(sheetRows.sheetId, sheetId));

  expect((await listChanges(sheetId)).sort()).toEqual(rowIds.slice(1).sort());
});

test('records deleted and restored rows', async () => {
  const { sheetId, rowIds } = await createIndexedSheet();
  const rowId = takeFirst(rowIds);

  await database.update(sheetRows).set({ deletedAt: new Date() }).where(eq(sheetRows.id, rowId));
  await database.update(sheetRows).set({ deletedAt: null }).where(eq(sheetRows.id, rowId));

  expect(await listChanges(sheetId)).toEqual([rowId, rowId]);
});

test('ignores a row that only moves', async () => {
  const { sheetId } = await createIndexedSheet();

  await database.update(sheetRows).set({ position: 9 }).where(eq(sheetRows.sheetId, sheetId));

  expect(await listChanges(sheetId)).toEqual([]);
});

test('forgets changes of a transaction that is rolled back', async () => {
  const { sheetId } = await createIndexedSheet();

  await expect(
    database.transaction(async (transaction) => {
      await transaction
        .update(sheetRows)
        .set({ deletedAt: new Date() })
        .where(eq(sheetRows.sheetId, sheetId));
      throw new Error('Stop');
    }),
  ).rejects.toThrow('Stop');

  expect(await listChanges(sheetId)).toEqual([]);
});

test('records a lead once when several of its cells are filled together', async () => {
  const fixture = await createIndexedSheet();
  const rowId = takeFirst(fixture.rowIds);
  const cell = emailCell(fixture, rowId);

  await database.insert(enrichedCells).values([
    { ...cell, status: 'found' },
    { ...cell, columnId: fixture.domainColumnId, status: 'not_found' },
  ]);

  expect(await listChanges(fixture.sheetId)).toEqual([rowId]);
});

test('records a cell again when its value or edit changes, not when only its status does', async () => {
  const fixture = await createIndexedSheet();
  const { sheetId, versionId } = fixture;
  const rowId = takeFirst(fixture.rowIds);
  const run = takeFirst(
    await database
      .insert(runs)
      .values({ sheetId, versionId, columnName: 'Work email', kind: 'full' })
      .returning({ id: runs.id }),
  );
  await database.insert(enrichedCells).values({ ...emailCell(fixture, rowId), status: 'error' });
  await forgetChanges(sheetId);
  const change = (values: Partial<typeof enrichedCells.$inferInsert>) =>
    database.update(enrichedCells).set(values).where(eq(enrichedCells.rowId, rowId));

  await change({ status: 'not_found', runId: run.id });
  expect(await listChanges(sheetId)).toEqual([]);

  await change({ valueRunId: run.id });
  await change({ editedAt: new Date() });
  expect(await listChanges(sheetId)).toEqual([rowId, rowId]);
});

test('records a cell that an upsert changes', async () => {
  const fixture = await createIndexedSheet();
  const rowId = takeFirst(fixture.rowIds);
  const cell = { ...emailCell(fixture, rowId), status: 'found' as const };
  await database.insert(enrichedCells).values(cell);
  await forgetChanges(fixture.sheetId);

  await database
    .insert(enrichedCells)
    .values(cell)
    .onConflictDoUpdate({
      target: [enrichedCells.rowId, enrichedCells.columnId],
      set: { editedAt: new Date() },
    });

  expect(await listChanges(fixture.sheetId)).toEqual([rowId]);
});

test('records the whole list when what its columns mean changes', async () => {
  const { sheetId, emailColumnId } = await createIndexedSheet();
  const change = (values: Partial<typeof sheetColumns.$inferInsert>) =>
    database.update(sheetColumns).set(values).where(eq(sheetColumns.id, emailColumnId));

  await change({ name: 'Email', width: 240 });
  expect(await listChanges(sheetId)).toEqual([]);

  await change({ field: null });
  await change({ deletedAt: new Date() });
  expect(await listChanges(sheetId)).toEqual([null, null]);
});

test('records a new column only when it holds a field', async () => {
  const { sheetId } = await createIndexedSheet();
  const column = { sheetId, kind: 'text' as const };

  await database.insert(sheetColumns).values({ ...column, key: 3, name: 'Notes', position: 3 });
  expect(await listChanges(sheetId)).toEqual([]);

  await database.insert(sheetColumns).values([
    { ...column, key: 4, name: 'Name', position: 4, field: 'name' },
    { ...column, key: 5, name: 'Company', position: 5, field: 'company' },
  ]);
  expect(await listChanges(sheetId)).toEqual([null]);
});

test('records deleted and restored lists, not renamed ones', async () => {
  const first = await createIndexedSheet();
  const second = await createIndexedSheet();
  const both = inArray(sheets.id, [first.sheetId, second.sheetId]);

  await database.update(sheets).set({ name: 'Renamed' }).where(both);
  expect(await listChanges(first.sheetId)).toEqual([]);

  await database.update(sheets).set({ deletedAt: new Date() }).where(both);
  await database.update(sheets).set({ deletedAt: null }).where(eq(sheets.id, first.sheetId));
  expect(await listChanges(first.sheetId)).toEqual([null, null]);
  expect(await listChanges(second.sheetId)).toEqual([null]);
});
