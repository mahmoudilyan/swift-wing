import { randomUUID } from 'node:crypto';
import type { Database } from '../src/create-database.ts';
import {
  attempts,
  enrichedCells,
  importRejections,
  imports,
  lookups,
  runCells,
  runPrices,
  runs,
  workspaceUsage,
} from '../src/schema/index.ts';
import { createSheetFixture } from './sheet-fixture.ts';

type FilledSheet = {
  sheetId: string;
  emailColumnId: string;
  versionId: string;
  rowId: string;
};

async function createImport(database: Database, sheetId: string) {
  const [created] = await database
    .insert(imports)
    .values({
      sheetId,
      requestId: randomUUID(),
      fileName: 'leads.csv',
      columns: ['Work email', 'Domain'],
      importedCount: 5,
      rejectedCount: 1,
    })
    .returning({ id: imports.id });
  if (created === undefined) {
    throw new Error('The import was not recorded');
  }
  await database
    .insert(importRejections)
    .values({ importId: created.id, lineNumber: 7, summary: 'Ada', reason: 'It has 1 value.' });
  return created.id;
}

async function createFinishedRun(
  database: Database,
  { sheetId, versionId, emailColumnId }: FilledSheet,
) {
  const [run] = await database
    .insert(runs)
    .values({
      sheetId,
      versionId,
      columnId: emailColumnId,
      columnName: 'Work email',
      kind: 'full',
      status: 'finished',
      spentMicros: 7000,
      finishedAt: new Date('2026-12-15T00:00:00Z'),
    })
    .returning({ id: runs.id });
  if (run === undefined) {
    throw new Error('The run was not created');
  }
  await database
    .insert(runPrices)
    .values({ runId: run.id, endpointId: 'finder', priceMicros: 7000 });
  return run.id;
}

async function createResult(
  database: Database,
  { sheetId, emailColumnId, rowId, runId }: FilledSheet & { runId: string },
) {
  await database.insert(runCells).values({ sheetId, runId, rowId, ordinal: 1, status: 'found' });
  const [lookup] = await database
    .insert(lookups)
    .values({
      runId,
      endpointId: 'finder',
      inputHash: 'hash',
      pass: 1,
      status: 'found',
      ownerRowId: rowId,
      usageMonth: '2026-12-01',
      tokenFingerprint: 'fingerprint',
      reservedMicros: 0,
      costMicros: 7000,
      costSource: 'treg',
      value: 'ada@example.com',
    })
    .returning({ id: lookups.id });
  if (lookup === undefined) {
    throw new Error('The lookup was not created');
  }
  await database
    .insert(attempts)
    .values({ runId, rowId, pass: 1, position: 1, lookupId: lookup.id, outcome: 'accepted' });
  await database.insert(enrichedCells).values({
    sheetId,
    rowId,
    columnId: emailColumnId,
    status: 'found',
    runId,
    valueRunId: runId,
    valueEndpointId: 'finder',
  });
}

export async function createFilledSheet(
  database: Database,
  options?: Parameters<typeof createSheetFixture>[1],
) {
  const fixture = await createSheetFixture(database, options);
  const [rowId] = fixture.rowIds;
  if (rowId === undefined) {
    throw new Error('The sheet has no rows');
  }
  const sheet = { ...fixture, rowId };
  const importId = await createImport(database, sheet.sheetId);
  const runId = await createFinishedRun(database, sheet);
  await createResult(database, { ...sheet, runId });
  return { ...sheet, importId, runId };
}

export async function createFilledWorkspace(database: Database) {
  const sheet = await createFilledSheet(database);
  await database
    .insert(workspaceUsage)
    .values({ workspaceId: sheet.workspaceId, month: '2026-12-01', spentMicros: 7000 });
  return sheet;
}
