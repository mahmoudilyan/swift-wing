import type { ColumnOutput, LeadFilterOperator } from '@swift-wing/shared';
import { expect, test } from 'vitest';
import {
  ensureEnrichmentColumn,
  findWaterfall,
  listLeads,
  listLiveColumns,
  saveWaterfallVersion,
} from '../src/index.ts';
import { createWorkspace } from './enriched-list.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { openTestDatabase } from './open-test-database.ts';

const database = await openTestDatabase();

async function openStores(followers: readonly string[] = ['']) {
  const workspaceId = await createWorkspace(database);
  const { listId: sheetId } = await importTestFile(database, {
    workspaceId,
    fileColumns: ['Company', 'Website', 'Country', 'Instagram followers'],
    targets: [
      toField('company'),
      toField('company_domain'),
      toField('country'),
      { kind: 'new', name: 'Instagram followers' },
    ],
    rows: toRows(
      followers.map((count, index) => [
        `Store ${String(index + 1)}`,
        `store-${String(index + 1)}.example`,
        'Saudi Arabia',
        count,
      ]),
    ),
  });
  const columns = await listLiveColumns(database, sheetId);
  const reference = { workspaceId, sheetId };
  const domainId = columns.find(({ field }) => field === 'company_domain')?.id ?? '';

  async function addColumn(output: ColumnOutput) {
    const added = await ensureEnrichmentColumn(database, {
      ...reference,
      output,
      inputs: [{ name: 'domain', columnId: domainId }],
    });
    if (added.status !== 'added') {
      throw new Error(`The column was not added: ${added.status}`);
    }
    const saved = await saveWaterfallVersion(database, {
      ...reference,
      columnId: added.columnId,
    });
    const waterfall = await findWaterfall(database, {
      workspaceId,
      versionId: saved?.versionId ?? '',
    });
    return { ...added, waterfall };
  }
  return { addColumn, columns, reference };
}

test('takes the name and the country along for the Google rating', async () => {
  const { addColumn } = await openStores();
  const { waterfall } = await addColumn('google_rating');

  expect(waterfall?.inputs.map(({ name }) => name).toSorted()).toEqual([
    'company',
    'country',
    'domain',
  ]);
  expect(waterfall?.steps).toMatchObject([
    { endpointId: 'crawl4ai.google.serp.maps', priceMicros: 280, chargeBasis: 'lookup' },
    {
      endpointId: 'dataforseo.serp-google-maps-live-advanced',
      priceMicros: 2000,
      chargeBasis: 'lookup',
    },
  ]);
});

test('reads the Instagram column once the list has one', async () => {
  const { addColumn, reference } = await openStores();
  const before = await addColumn('instagram_followers');
  expect(before.waterfall?.inputs.map(({ name }) => name)).toEqual(['domain']);
  expect(before.waterfall?.steps).toMatchObject([{ priceMicros: 940, chargeBasis: 'result' }]);

  const instagram = await addColumn('instagram');
  const saved = await saveWaterfallVersion(database, { ...reference, columnId: before.columnId });
  const after = await findWaterfall(database, {
    workspaceId: reference.workspaceId,
    versionId: saved?.versionId ?? '',
  });

  expect(after?.inputs).toContainEqual(
    expect.objectContaining({ name: 'instagram', columnId: instagram.columnId }),
  );
});

test.each([
  ['personal_email', ['linkedin_url'], ['founder_linkedin']],
  [
    'work_email',
    ['name', 'company'],
    ['founder_name', 'company', 'company_domain', 'founder_linkedin'],
  ],
] as const)(
  'looks up a %s for the founder, not for somebody else',
  async (output, needed, read) => {
    const { addColumn, reference } = await openStores();
    await addColumn('founder_name');
    await addColumn('founder_linkedin');
    const columns = await listLiveColumns(database, reference.sheetId);
    const sources = { name: 'founder_name', company: 'company', linkedin_url: 'founder_linkedin' };
    const added = await ensureEnrichmentColumn(database, {
      ...reference,
      output,
      inputs: needed.map((name) => ({
        name,
        columnId: columns.find(({ field }) => field === sources[name])?.id ?? '',
      })),
    });
    const saved = await saveWaterfallVersion(database, {
      ...reference,
      columnId: added.status === 'added' ? added.columnId : '',
    });
    const waterfall = await findWaterfall(database, {
      workspaceId: reference.workspaceId,
      versionId: saved?.versionId ?? '',
    });

    const fields = waterfall?.inputs.map(
      ({ columnId }) => columns.find(({ id }) => id === columnId)?.field,
    );
    expect(fields?.toSorted()).toEqual([...read].toSorted());
  },
);

test.each(['industry', 'company_size', 'meta_ads'] as const)(
  'needs only the website for %s',
  async (output) => {
    const { addColumn } = await openStores();
    const { waterfall } = await addColumn(output);
    expect(waterfall?.inputs.map(({ name }) => name)).toEqual(['domain']);
    expect(waterfall?.steps).toMatchObject([{ chargeBasis: 'lookup' }]);
  },
);

const followers = ['900', '24,310', '', '1000', 'many', '4.6 (212)'];

async function find(
  { columns, reference }: Awaited<ReturnType<typeof openStores>>,
  view: {
    filter?: { operator: LeadFilterOperator; value: string };
    direction?: 'asc' | 'desc';
  },
) {
  const key = columns.find(({ name }) => name === 'Instagram followers')?.key ?? 0;
  const { direction, filter } = view;
  const page = await listLeads(database, {
    ...reference,
    ...{ offset: 0, limit: 50 },
    view: {
      search: '',
      filters: filter === undefined ? [] : [{ key, ...filter }],
      sort: direction === undefined ? null : { key, direction },
    },
  });
  return page?.leads.map(({ number }) => number);
}

test.each([
  { operator: 'more_than', value: '900', numbers: [2, 4] },
  { operator: 'more_than', value: '1,000', numbers: [2] },
  { operator: 'less_than', value: '1000', numbers: [1, 6] },
  { operator: 'less_than', value: '4.7', numbers: [6] },
  { operator: 'more_than', value: '', numbers: [1, 2, 3, 4, 5, 6] },
] as const)('finds leads with $operator $value', async ({ numbers, ...filter }) => {
  expect(await find(await openStores(followers), { filter })).toEqual(numbers);
});

test('sorts followers as numbers, with leads without a number last', async () => {
  const stores = await openStores(followers);
  await stores.addColumn('instagram_followers');

  expect(await find(stores, { direction: 'asc' })).toEqual([6, 1, 4, 2, 3, 5]);
  expect(await find(stores, { direction: 'desc' })).toEqual([2, 4, 1, 6, 3, 5]);
});
