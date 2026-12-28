import { emptyLeadView } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  findImportResult,
  findListHead,
  findRun,
  findUsage,
  findWaterfall,
  listAttempts,
  listEnrichedCells,
  listLeads,
  listRunCells,
} from '../src/index.ts';
import { attempts, imports, waterfallSteps } from '../src/schema/index.ts';
import { createFilledWorkspace } from './filled-workspace.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const missingWorkspaceId = '0193b4c0-0000-7000-8000-000000000000';
const { workspaceId, sheetId, rowId, versionId, runId } = await createFilledWorkspace(database);
const at = new Date('2026-12-15T00:00:00Z');
const page = { view: emptyLeadView, offset: 0, limit: 100 };
const { id: importId } = takeFirst(await database.select({ id: imports.id }).from(imports));

function readEverything(workspaceId: string) {
  return Promise.all([
    findUsage(database, { workspaceId, at }),
    findListHead(database, { workspaceId, sheetId }),
    listLeads(database, { workspaceId, sheetId, ...page }),
    findImportResult(database, { workspaceId, importId, shownRejections: 100 }),
    listEnrichedCells(database, { workspaceId, sheetId, rowIds: [rowId] }),
    findWaterfall(database, { workspaceId, versionId }),
    findRun(database, { workspaceId, runId }),
    listRunCells(database, { workspaceId, runId }),
    listAttempts(database, { workspaceId, runId, rowId }),
  ]);
}

test('the owner reads every table', async () => {
  const [usage, sheet, leads, sheetImport, enriched, waterfall, run, cells, tried] =
    await readEverything(workspaceId);
  expect(usage).toEqual({ reservedMicros: 0, spentMicros: 7000, allowanceMicros: null });
  expect(sheet?.columns.map((column) => column.name)).toEqual(['Work email', 'Domain']);
  expect(leads?.matchCount).toBe(5);
  expect(sheetImport?.rejections).toHaveLength(1);
  expect(enriched).toMatchObject([{ status: 'found', valueEndpointId: 'finder' }]);
  expect(waterfall).toMatchObject({
    inputs: [{ name: 'domain' }],
    steps: [{ endpointId: 'finder' }],
  });
  expect(run).toMatchObject({
    prices: [{ endpointId: 'finder' }],
    counts: { found: 1, queued: 0 },
  });
  expect(cells).toHaveLength(1);
  expect(tried).toMatchObject([{ lookup: { value: 'ada@example.com' } }]);
});

test('another workspace reads nothing', async () => {
  const other = await createSheetFixture(database);
  await expect(readEverything(other.workspaceId)).resolves.toEqual([
    { reservedMicros: 0, spentMicros: 0, allowanceMicros: null },
    undefined,
    undefined,
    undefined,
    [],
    undefined,
    undefined,
    [],
    [],
  ]);
});

test('has no usage for a workspace that does not exist', async () => {
  await expect(
    findUsage(database, { workspaceId: missingWorkspaceId, at }),
  ).resolves.toBeUndefined();
});

test('reads the usage of the asked month only', async () => {
  await expect(
    findUsage(database, { workspaceId, at: new Date('2027-01-01T00:00:00Z') }),
  ).resolves.toEqual({ reservedMicros: 0, spentMicros: 0, allowanceMicros: null });
});

test('lists attempts by pass, then position, with or without a lookup', async () => {
  const filled = await createFilledWorkspace(database);
  const cell = { runId: filled.runId, rowId: filled.rowId };
  await database.insert(attempts).values([
    { ...cell, pass: 2, position: 1, outcome: 'missing_input' },
    { ...cell, pass: 1, position: 2, outcome: 'over_row_limit' },
  ]);

  const tried = await listAttempts(database, { workspaceId: filled.workspaceId, ...cell });

  expect(
    tried.map(({ attempt, lookup }) => [attempt.pass, attempt.position, lookup?.value]),
  ).toEqual([
    [1, 1, 'ada@example.com'],
    [1, 2, undefined],
    [2, 1, undefined],
  ]);
  expect(tried.at(-1)?.lookup).toBeNull();
});

test('reads the steps of a waterfall in the order the user chose', async () => {
  const fixture = await createSheetFixture(database);
  const step = { versionId: fixture.versionId, priceMicros: 7000, chargeBasis: 'lookup' } as const;
  await database.insert(waterfallSteps).values([
    { ...step, position: 3, endpointId: 'last' },
    { ...step, position: 2, endpointId: 'middle' },
  ]);

  const waterfall = await findWaterfall(database, fixture);

  expect(waterfall?.steps.map(({ endpointId }) => endpointId)).toEqual([
    'finder',
    'middle',
    'last',
  ]);
});
