import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  enrichedCells,
  lookups,
  runCells,
  runs,
  sheetColumns,
  waterfallInputs,
  workspaces,
  workspaceUsage,
} from '../src/schema/index.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';

const database = await openTestDatabase();

async function violationOf(query: Promise<unknown>) {
  return query.then(
    () => null,
    (error: unknown) => error,
  );
}

async function createRun({ sheetId, versionId }: { sheetId: string; versionId: string }) {
  const [run] = await database
    .insert(runs)
    .values({ sheetId, versionId, columnName: 'Work email', kind: 'full' })
    .returning({ id: runs.id });
  if (run === undefined) {
    throw new Error('The run was not created');
  }
  return run.id;
}

function firstRowId({ rowIds }: { rowIds: string[] }) {
  const [rowId] = rowIds;
  if (rowId === undefined) {
    throw new Error('The sheet has no rows');
  }
  return rowId;
}

test('refuses a run that uses a waterfall from another workspace', async () => {
  const mine = await createSheetFixture(database);
  const theirs = await createSheetFixture(database);
  const error = await violationOf(
    database.insert(runs).values({
      sheetId: mine.sheetId,
      versionId: theirs.versionId,
      columnName: 'Work email',
      kind: 'full',
    }),
  );
  expect(error).toMatchObject({ cause: { code: '23503' } });
});

test('refuses a waterfall input from another workspace', async () => {
  const mine = await createSheetFixture(database);
  const theirs = await createSheetFixture(database);
  const error = await violationOf(
    database.insert(waterfallInputs).values({
      sheetId: mine.sheetId,
      versionId: mine.versionId,
      name: 'other',
      columnId: theirs.domainColumnId,
    }),
  );
  expect(error).toMatchObject({ cause: { code: '23503' } });
});

test('refuses a run cell for a row from another workspace', async () => {
  const mine = await createSheetFixture(database);
  const theirs = await createSheetFixture(database);
  const runId = await createRun(mine);
  const error = await violationOf(
    database
      .insert(runCells)
      .values({ sheetId: mine.sheetId, runId, rowId: firstRowId(theirs), ordinal: 1 }),
  );
  expect(error).toMatchObject({ cause: { code: '23503' } });
});

test('refuses an enriched cell that mixes sheets', async () => {
  const mine = await createSheetFixture(database);
  const theirs = await createSheetFixture(database);
  const error = await violationOf(
    database.insert(enrichedCells).values({
      sheetId: mine.sheetId,
      rowId: firstRowId(mine),
      columnId: theirs.emailColumnId,
      status: 'found',
    }),
  );
  expect(error).toMatchObject({ cause: { code: '23503' } });
});

test('refuses to hard delete a column that a waterfall uses', async () => {
  const mine = await createSheetFixture(database);
  const error = await violationOf(
    database.delete(sheetColumns).where(eq(sheetColumns.id, mine.emailColumnId)),
  );
  expect(error).toMatchObject({ cause: { code: '23503' } });
});

test('refuses to hard delete a workspace that has sheets', async () => {
  const mine = await createSheetFixture(database);
  const error = await violationOf(
    database.delete(workspaces).where(eq(workspaces.id, mine.workspaceId)),
  );
  expect(error).toMatchObject({ cause: { code: '23503' } });
});

test('refuses a second unfinished run on the same cell', async () => {
  const mine = await createSheetFixture(database);
  const cell = {
    sheetId: mine.sheetId,
    rowId: firstRowId(mine),
    heldColumnId: mine.emailColumnId,
    ordinal: 1,
  };
  await database.insert(runCells).values({ ...cell, runId: await createRun(mine) });
  const error = await violationOf(
    database.insert(runCells).values({ ...cell, runId: await createRun(mine) }),
  );
  expect(error).toMatchObject({ cause: { code: '23505' } });
});

test('refuses a paused run without a reason', async () => {
  const mine = await createSheetFixture(database);
  const runId = await createRun(mine);
  const error = await violationOf(
    database.update(runs).set({ status: 'paused' }).where(eq(runs.id, runId)),
  );
  expect(error).toMatchObject({ cause: { code: '23514' } });
});

test('refuses a usage month that does not start on the first', async () => {
  const mine = await createSheetFixture(database);
  const error = await violationOf(
    database.insert(workspaceUsage).values({ workspaceId: mine.workspaceId, month: '2026-12-02' }),
  );
  expect(error).toMatchObject({ cause: { code: '23514' } });
});

test('refuses a closed lookup without a cost', async () => {
  const mine = await createSheetFixture(database);
  const error = await violationOf(
    database.insert(lookups).values({
      runId: await createRun(mine),
      endpointId: 'finder',
      inputHash: 'hash',
      pass: 1,
      status: 'found',
      ownerRowId: firstRowId(mine),
      usageMonth: '2026-12-01',
      tokenFingerprint: 'fingerprint',
      reservedMicros: 0,
    }),
  );
  expect(error).toMatchObject({ cause: { code: '23514' } });
});
