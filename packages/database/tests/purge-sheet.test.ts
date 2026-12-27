import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import type { Database, Transaction } from '../src/create-database.ts';
import { findUsage, purgeSheet, saveAttemptOutcome, startRun } from '../src/index.ts';
import type { RunStatus } from '../src/index.ts';
import {
  attempts,
  enrichedCells,
  importRejections,
  imports,
  lookups,
  runCells,
  runPrices,
  runs,
  sheetColumns,
  sheetRows,
  sheets,
  waterfallInputs,
  waterfallSteps,
  waterfallVersions,
} from '../src/schema/index.ts';
import { createFilledSheet, createFilledWorkspace } from './filled-workspace.ts';
import { waitForLockWaits } from './lock-waits.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';

const database = await openTestDatabase();
const missingSheetId = '0193b4c0-0000-7000-8000-000000000000';

type FilledSheet = Awaited<ReturnType<typeof createFilledSheet>>;

function setDeletedAt(
  connection: Database | Transaction,
  sheetId: string,
  deletedAt: Date | null = new Date(),
) {
  return connection.update(sheets).set({ deletedAt }).where(eq(sheets.id, sheetId));
}

async function createDeletedSheet() {
  const sheet = await createFilledWorkspace(database);
  await setDeletedAt(database, sheet.sheetId);
  return sheet;
}

function readRecords({ sheetId, importId, versionId, runId }: FilledSheet) {
  return Promise.all([
    database.select().from(sheets).where(eq(sheets.id, sheetId)),
    database.select().from(sheetColumns).where(eq(sheetColumns.sheetId, sheetId)),
    database.select().from(sheetRows).where(eq(sheetRows.sheetId, sheetId)),
    database.select().from(imports).where(eq(imports.sheetId, sheetId)),
    database.select().from(importRejections).where(eq(importRejections.importId, importId)),
    database.select().from(waterfallVersions).where(eq(waterfallVersions.sheetId, sheetId)),
    database.select().from(waterfallInputs).where(eq(waterfallInputs.sheetId, sheetId)),
    database.select().from(waterfallSteps).where(eq(waterfallSteps.versionId, versionId)),
    database.select().from(runs).where(eq(runs.sheetId, sheetId)),
    database.select().from(runPrices).where(eq(runPrices.runId, runId)),
    database.select().from(runCells).where(eq(runCells.sheetId, sheetId)),
    database.select().from(lookups).where(eq(lookups.runId, runId)),
    database.select().from(attempts).where(eq(attempts.runId, runId)),
    database.select().from(enrichedCells).where(eq(enrichedCells.sheetId, sheetId)),
  ]);
}

function addTestRun({ sheetId, versionId }: FilledSheet, status: RunStatus) {
  return database.insert(runs).values({
    sheetId,
    versionId,
    columnName: 'Work email',
    kind: 'test',
    status,
    pauseReason: status === 'paused' ? 'spending_limit' : null,
  });
}

async function expectRefusal(
  sheet: FilledSheet,
  request: Partial<Parameters<typeof purgeSheet>[1]> = {},
) {
  const { workspaceId, sheetId } = sheet;
  const before = await readRecords(sheet);

  await expect(purgeSheet(database, { workspaceId, sheetId, ...request })).resolves.toBe(false);

  expect(before.every((records) => records.length > 0)).toBe(true);
  expect(await readRecords(sheet)).toEqual(before);
}

test('removes a deleted sheet and everything in it', async () => {
  const sheet = await createDeletedSheet();
  const before = await readRecords(sheet);

  await expect(purgeSheet(database, sheet)).resolves.toBe(true);

  expect(before.every((records) => records.length > 0)).toBe(true);
  expect(await readRecords(sheet)).toEqual(before.map(() => []));
});

test('leaves another sheet of the same workspace whole', async () => {
  const sheet = await createDeletedSheet();
  const other = await createFilledSheet(database, { workspaceId: sheet.workspaceId });
  await addTestRun(other, 'running');
  const before = await readRecords(other);

  await expect(purgeSheet(database, sheet)).resolves.toBe(true);

  expect(before.every((records) => records.length > 0)).toBe(true);
  expect(await readRecords(other)).toEqual(before);
});

test("keeps the month's usage", async () => {
  const sheet = await createDeletedSheet();
  const request = { workspaceId: sheet.workspaceId, at: new Date('2026-12-15T00:00:00Z') };
  const before = await findUsage(database, request);

  await expect(purgeSheet(database, sheet)).resolves.toBe(true);

  expect(before).toEqual({ reservedMicros: 0, spentMicros: 7000, allowanceMicros: null });
  expect(await findUsage(database, request)).toEqual(before);
});

test('removes a sheet whose run was ended', async () => {
  const sheet = await createDeletedSheet();
  await database.update(runs).set({ status: 'ended' }).where(eq(runs.id, sheet.runId));

  await expect(purgeSheet(database, sheet)).resolves.toBe(true);
});

test('refuses a sheet that is not deleted', async () => {
  await expectRefusal(await createFilledWorkspace(database));
});

test.each(['starting', 'running', 'paused', 'stopping', 'stopped', 'ending'] as const)(
  'refuses a sheet with an unfinished run: %s',
  async (status) => {
    const sheet = await createDeletedSheet();
    await addTestRun(sheet, status);

    await expectRefusal(sheet);
  },
);

test('ignores another workspace', async () => {
  const other = await createSheetFixture(database);

  await expectRefusal(await createDeletedSheet(), { workspaceId: other.workspaceId });
});

test('ignores a sheet that does not exist', async () => {
  await expectRefusal(await createDeletedSheet(), { sheetId: missingSheetId });
});

test('refuses a sheet whose run started while the purge waited', async () => {
  const sheet = await createDeletedSheet();

  const purged = await database.transaction(async (transaction) => {
    await setDeletedAt(transaction, sheet.sheetId, null);
    const started = await startRun(transaction, {
      workspaceId: sheet.workspaceId,
      versionId: sheet.versionId,
      columnName: 'Work email',
      kind: 'full',
      rowIds: sheet.rowIds,
      spendingLimitMicros: null,
    });
    expect(started.status).toBe('started');
    await setDeletedAt(transaction, sheet.sheetId);
    const pending = purgeSheet(database, sheet);
    await waitForLockWaits(database, 1);
    return { pending };
  });

  await expect(purged.pending).resolves.toBe(false);
  expect(await database.$count(runs, eq(runs.sheetId, sheet.sheetId))).toBe(2);
});

test('refuses a sheet that was restored while the purge waited', async () => {
  const sheet = await createDeletedSheet();

  const purged = await database.transaction(async (transaction) => {
    await setDeletedAt(transaction, sheet.sheetId, null);
    const pending = purgeSheet(database, sheet);
    await waitForLockWaits(database, 1);
    return { pending };
  });

  await expect(purged.pending).resolves.toBe(false);
  expect(await database.$count(sheets, eq(sheets.id, sheet.sheetId))).toBe(1);
});

test('a skipped step that waited while its run was purged is not recorded', async () => {
  const sheet = await createDeletedSheet();
  const { workspaceId, runId, rowId } = sheet;

  const pending = await database.transaction(async (transaction) => {
    await transaction
      .select({ id: waterfallVersions.id })
      .from(waterfallVersions)
      .where(eq(waterfallVersions.id, sheet.versionId))
      .for('update');
    const purged = purgeSheet(database, sheet);
    await waitForLockWaits(database, 1);
    const saved = saveAttemptOutcome(database, {
      workspaceId,
      runId,
      rowId,
      pass: 1,
      position: 2,
      outcome: 'missing_input',
    });
    await waitForLockWaits(database, 2);
    return { results: Promise.all([purged, saved]) };
  });

  expect(await pending.results).toEqual([true, false]);
});
