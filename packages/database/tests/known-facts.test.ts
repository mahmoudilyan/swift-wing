import type { ColumnOutput, CompanyFacts } from '@swift-wing/shared';
import { eq, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  beginRun,
  ensureEnrichmentColumn,
  findLookup,
  listLiveColumns,
  recordSend,
  reserveLookup,
  settleLookup,
  startColumnRun,
} from '../src/index.ts';
import { lookups, sheetRows } from '../src/schema/index.ts';
import { at, createWorkspace, noGroups } from './enriched-list.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { openTestDatabase } from './open-test-database.ts';
import { readMoney } from './running-run.ts';

const database = await openTestDatabase();
const priceMicros = 740;

async function openList(workspaceId: string) {
  const { listId: sheetId } = await importTestFile(database, {
    workspaceId,
    fileColumns: ['Name', 'Website'],
    targets: [toField('name'), toField('company_domain')],
    rows: toRows([['Noor', 'noor.example']]),
  });
  const columns = await listLiveColumns(database, sheetId);
  const [row] = await database
    .select({ id: sheetRows.id })
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId));
  const reference = { workspaceId, sheetId };

  async function startRun(output: ColumnOutput) {
    const column = await ensureEnrichmentColumn(database, {
      ...reference,
      output,
      inputs: [{ name: 'domain', columnId: columns[1]?.id ?? '' }],
    });
    const started = await startColumnRun(database, {
      ...reference,
      columnId: 'columnId' in column ? column.columnId : '',
      selection: { kind: 'all' },
      include: { ...noGroups, failed: true, notFound: true, found: true },
      limitMicros: 100_000,
    });
    if (started.status !== 'started') {
      throw new Error(`The run did not start: ${started.status}`);
    }
    const run = { workspaceId, runId: started.runId };
    await beginRun(database, run);
    return { ...run, rowId: row?.id ?? '' };
  }
  return { startRun };
}

type Run = Awaited<ReturnType<Awaited<ReturnType<typeof openList>>['startRun']>>;

function reserve(run: Run, changes: { inputHash?: string; endpointId?: string } = {}) {
  return reserveLookup(database, {
    ...run,
    ...{ pass: 1, position: 1, priceMicros, tokenFingerprint: 'fingerprint', at },
    ...{ endpointId: 'crawl4ai.companies.enrich', inputHash: 'noor', ...changes },
  });
}

async function send(run: Run) {
  const reserved = await reserve(run);
  if (reserved.kind !== 'send') {
    throw new Error(`The lookup was not reserved: ${reserved.kind}`);
  }
  const { lookupId } = reserved;
  await recordSend(database, {
    ...run,
    lookupId,
    at: new Date(),
    tokenFingerprint: 'fingerprint',
  });
  return lookupId;
}

function settle(run: Run, lookupId: string, facts: CompanyFacts) {
  const { industry } = facts;
  return settleLookup(database, {
    ...run,
    lookupId,
    answer: {
      ...(industry === undefined ? { status: 'not_found' } : { status: 'found', value: industry }),
      costMicros: priceMicros,
      facts,
    },
  });
}

async function openPair() {
  const list = await openList(await createWorkspace(database));
  return {
    list,
    industry: await list.startRun('industry'),
    size: await list.startRun('company_size'),
  };
}

test.each([
  { facts: { industry: 'retail', company_size: '12' }, status: 'found', value: '12' },
  { facts: { industry: 'retail' }, status: 'not_found', value: null },
  { facts: {}, status: 'not_found', value: null },
])('fills the size from the paid industry lookup, $status', async ({ facts, status, value }) => {
  const { industry, size } = await openPair();
  await settle(industry, await send(industry), facts);

  const reserved = await reserve(size);

  if (reserved.kind !== 'closed') {
    throw new Error(`The size was not known: ${reserved.kind}`);
  }
  expect(await findLookup(database, { ...size, lookupId: reserved.lookupId })).toMatchObject({
    status,
    value,
    costMicros: 0,
    facts: null,
  });
  expect(await reserve(size)).toEqual(reserved);
  expect(await readMoney(database, size)).toEqual({
    reservedMicros: 0,
    spentMicros: 0,
    costMicros: 0,
  });
  expect(await readMoney(database, industry)).toMatchObject({ spentMicros: priceMicros });
});

test('waits while the other column asks, but not forever', async () => {
  const { industry, size } = await openPair();
  const lookupId = await send(industry);

  expect(await reserve(size)).toEqual({ kind: 'wait' });

  await database
    .update(lookups)
    .set({ sentAt: sql`clock_timestamp() - interval '3 minutes'` })
    .where(eq(lookups.id, lookupId));
  expect((await reserve(size)).kind).toBe('send');
});

test('two columns that ask at the same moment pay once', async () => {
  const { industry, size } = await openPair();

  const kinds = (await Promise.all([reserve(industry), reserve(size)])).map(({ kind }) => kind);

  expect(kinds.toSorted()).toEqual(['send', 'wait']);
});

test('asks again for old facts, other websites, other sources and other lists', async () => {
  const { industry, list, size } = await openPair();
  const lookupId = await send(industry);
  await settle(industry, lookupId, { industry: 'retail', company_size: '12' });
  const otherList = await openList(industry.workspaceId);

  expect((await reserve(await otherList.startRun('company_size'))).kind).toBe('send');
  expect((await reserve(size, { inputHash: 'lina' })).kind).toBe('send');

  await database
    .update(lookups)
    .set({ finishedAt: sql`clock_timestamp() - interval '31 days'` })
    .where(eq(lookups.id, lookupId));
  const rating = await list.startRun('google_rating');
  expect((await reserve(rating, { endpointId: 'crawl4ai.google.serp.maps' })).kind).toBe('send');
});

test('asks the source again when the same column runs again', async () => {
  const list = await openList(await createWorkspace(database));
  const first = await list.startRun('industry');
  await settle(first, await send(first), { industry: 'retail' });
  await database.execute(sql`update run_cells set status = 'found', held_column_id = null
    where run_id = ${first.runId}`);

  const second = await list.startRun('industry');

  expect((await reserve(second)).kind).toBe('send');
});
