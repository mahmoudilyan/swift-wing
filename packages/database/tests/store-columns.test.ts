import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  ensureEnrichmentColumn,
  findWaterfall,
  listLiveColumns,
  saveWaterfallVersion,
} from '../src/index.ts';
import { addLeadToList } from '../src/queries/move-lead.ts';
import { sheetRows } from '../src/schema/index.ts';
import { createWorkspace } from './enriched-list.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

async function openStoreList(
  extra: readonly string[] = [],
  { lead = 'Noor', workspaceId }: { lead?: string; workspaceId?: string } = {},
) {
  const owner = workspaceId ?? (await createWorkspace(database));
  const { listId: sheetId } = await importTestFile(database, {
    workspaceId: owner,
    fileColumns: ['Name', 'Website', ...extra],
    targets: [
      toField('name'),
      toField('company_domain'),
      ...extra.map((name) => ({ kind: 'new', name }) as const),
    ],
    rows: toRows([[lead, `${lead.toLowerCase()}.example`, ...extra.map(() => 'Typed in')]]),
  });
  const columns = await listLiveColumns(database, sheetId);
  const websiteId = columns.find(({ field }) => field === 'company_domain')?.id ?? '';
  const nameId = columns.find(({ field }) => field === 'name')?.id ?? '';
  return { reference: { workspaceId: owner, sheetId }, columns, nameId, websiteId };
}

test('adds a store column that reads the website and is free', async () => {
  const { nameId, reference, websiteId } = await openStoreList();
  const added = await ensureEnrichmentColumn(database, {
    ...reference,
    output: 'whatsapp',
    inputs: [
      { name: 'name', columnId: nameId },
      { name: 'domain', columnId: websiteId },
    ],
  });
  if (added.status !== 'added') {
    throw new Error(`The column was not added: ${added.status}`);
  }

  const columns = await listLiveColumns(database, reference.sheetId);
  expect(columns.at(-1)).toMatchObject({ field: 'whatsapp', kind: 'waterfall', name: 'WhatsApp' });

  const versions = await Promise.all(
    [1, 2].map(async () => {
      const saved = await saveWaterfallVersion(database, {
        ...reference,
        columnId: added.columnId,
      });
      return saved?.versionId ?? '';
    }),
  );
  expect(new Set(versions).size).toBe(1);
  const waterfall = await findWaterfall(database, {
    workspaceId: reference.workspaceId,
    versionId: versions[0] ?? '',
  });
  expect(waterfall).toMatchObject({
    version: { output: 'whatsapp' },
    inputs: [{ name: 'domain', columnId: websiteId }],
    steps: [{ endpointId: 'website', priceMicros: 0 }],
  });
});

test('refuses a store column without the column with the websites', async () => {
  const { nameId, reference } = await openStoreList();
  expect(
    await ensureEnrichmentColumn(database, {
      ...reference,
      output: 'instagram',
      inputs: [{ name: 'name', columnId: nameId }],
    }),
  ).toEqual({ status: 'input_not_found' });
});

test.each([
  { name: 'WhatsApp', output: 'whatsapp' },
  { name: 'Uses', output: 'tools' },
] as const)('goes on with the column $name of a company search', async ({ name, output }) => {
  const { columns, reference, websiteId } = await openStoreList([name]);
  const added = await ensureEnrichmentColumn(database, {
    ...reference,
    output,
    inputs: [{ name: 'domain', columnId: websiteId }],
  });

  const taken = columns.find((column) => column.name === name);
  expect(added).toEqual({ status: 'added', columnId: taken?.id });
  const after = await listLiveColumns(database, reference.sheetId);
  expect(after.find(({ id }) => id === taken?.id)).toMatchObject({ field: output, name });
});

test('takes store values along to a list with the same column', async () => {
  const source = await openStoreList(['WhatsApp']);
  const { workspaceId } = source.reference;
  await ensureEnrichmentColumn(database, {
    ...source.reference,
    output: 'whatsapp',
    inputs: [{ name: 'domain', columnId: source.websiteId }],
  });
  const target = await openStoreList(['WhatsApp'], { workspaceId, lead: 'Lina' });
  const [row] = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, source.reference.sheetId));

  const moved = await database.transaction((transaction) =>
    addLeadToList(transaction, {
      ...source.reference,
      rowId: row?.id ?? '',
      targetSheetId: target.reference.sheetId,
    }),
  );

  expect(moved).toBe('added');
  const copies = await database
    .select({ values: sheetRows.values })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, target.reference.sheetId))
    .orderBy(sheetRows.position);
  expect(copies.at(-1)?.values).toEqual({ '1': 'Noor', '2': 'noor.example', '3': 'Typed in' });
  expect(await listLiveColumns(database, target.reference.sheetId)).toHaveLength(3);
});
