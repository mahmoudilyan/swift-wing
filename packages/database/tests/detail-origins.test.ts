import { randomUUID } from 'node:crypto';
import type { RuleGroup } from '@swift-wing/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  createEmptyList,
  deleteColumn,
  editCell,
  emptyDeletedValues,
  ensureEnrichmentColumn,
  indexLeadChanges,
} from '../src/index.ts';
import { addLeadToList } from '../src/queries/move-lead.ts';
import { createLeadList as createListOfLeads } from '../src/queries/live-lists.ts';
import { leadChanges, leads, liveListLeads, sheetColumns, sheetRows } from '../src/schema/index.ts';
import { describeCompany, saveCompanies, startCompanyBuild } from './company-build.ts';
import {
  createEnrichedList,
  createWorkspace,
  finishRow,
  firstEndpointId,
  openRun,
  rowAt,
} from './enriched-list.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { createLeadList } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { describePeople, savePage, startTestBuild } from './people-build.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const found = { name: 'people_search', country: 'people_search', work_email: 'finder' };
const foundLead = { name: 'Ada', country: 'Germany', work_email: 'ada@acme.com', phone: '+49301' };
const foundFields = ['name', 'country', 'work_email', 'phone'] as const;

const adas: RuleGroup = {
  ...{ kind: 'group', id: 'all', match: 'all' },
  rules: [{ kind: 'rule', id: 'name', field: 'name', operator: 'any_of', values: ['Ada'] }],
};

async function listColumnsOf(sheetId: string) {
  return database
    .select()
    .from(sheetColumns)
    .where(and(eq(sheetColumns.sheetId, sheetId), isNull(sheetColumns.deletedAt)));
}

async function readByField(sheetId: string, part: 'origins' | 'values') {
  const columns = await listColumnsOf(sheetId);
  const rows = await database
    .select()
    .from(sheetRows)
    .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)))
    .orderBy(sheetRows.position);
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row[part]).map(([key, text]) => {
        const column = columns.find((one) => String(one.key) === key);
        return [column?.field ?? column?.name ?? `gone ${key}`, text];
      }),
    ),
  );
}

const readOrigins = (sheetId: string) => readByField(sheetId, 'origins');

async function readLeadOrigins(sheetId: string) {
  const rows = await database
    .select({ origins: leads.origins })
    .from(leads)
    .innerJoin(sheetRows, eq(sheetRows.id, leads.rowId))
    .where(eq(leads.sheetId, sheetId))
    .orderBy(sheetRows.position);
  return rows.map(({ origins }) => origins);
}

async function indexAll() {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}

async function createFoundList(workspaceId: string) {
  const list = await createLeadList(database, {
    workspaceId,
    fields: foundFields,
    leads: [foundLead],
  });
  const rowId = takeFirst(list.rowIds);
  const setOrigins = (origins: Record<string, string>) =>
    database.update(sheetRows).set({ origins }).where(eq(sheetRows.id, rowId));
  await setOrigins({ 1: 'people_search', 2: 'people_search', 3: 'finder' });
  const [name, country, email, phone] = await listColumnsOf(list.sheetId);
  const edit = (columnId: string | undefined, value: string | null) =>
    editCell(database, { workspaceId, rowId, columnId: columnId ?? '', value });
  return { ...list, rowId, setOrigins, edit, columns: { name, country, email, phone } };
}

async function saveLeads(workspaceId: string, isLive: boolean) {
  const result = await createListOfLeads(database, {
    ...{ workspaceId, requestId: randomUUID(), name: 'Everybody', isLive },
    rules: adas,
  });
  if (result.status !== 'created') {
    throw new Error(result.status);
  }
  return result.listId;
}

test('a people search found the name and the country, and nothing else', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startTestBuild(database, { workspaceId });
  await savePage(database, buildId, describePeople(1, 2), { country: 'Germany' });

  const origins = { name: 'people_search', country: 'people_search' };
  expect(await readOrigins(listId)).toEqual([origins, origins]);
  expect(await readLeadOrigins(listId)).toEqual([origins, origins]);
});

test('a people search without a country leaves no origin for it', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startTestBuild(database, { workspaceId });
  await savePage(database, buildId, describePeople(1, 1));

  expect(await readOrigins(listId)).toEqual([{ name: 'people_search' }]);
});

test('a store search says for each detail whether the website or the catalog had it', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startCompanyBuild(database, { workspaceId });
  await saveCompanies(database, buildId, [
    describeCompany(1, {
      origins: { country: 'store_catalog', email: 'store_website', phone: 'store_catalog' },
    }),
    describeCompany(2, {
      ...{ countryCode: null, email: null },
      origins: { country: null, email: null, phone: 'store_website' },
    }),
    describeCompany(3, { origins: { country: null, email: null, phone: null } }),
  ]);

  const origins = [
    { country: 'store_catalog', work_email: 'store_website', phone: 'store_catalog' },
    { phone: 'store_website' },
    { country: 'unknown', work_email: 'unknown', phone: 'unknown' },
  ];
  expect(await readOrigins(listId)).toEqual(origins);
  expect(await readLeadOrigins(listId)).toEqual(origins);
});

test('a lookup leaves its id, also when the text was there before', async () => {
  const list = await createEnrichedList(database, { leads: [['Ada', 'Acme']] });
  const rowId = rowAt(list, 0);
  const edit = (value: string) =>
    editCell(database, { ...list.reference, rowId, columnId: list.columnId, value });
  await edit('ada@example.com');
  expect(await readOrigins(list.sheetId)).toEqual([{}]);
  await indexAll();
  const run = await list.startRun({ include: { typed: true } });
  await openRun(database, run);

  expect(await finishRow(database, { ...run, rowId }, 'found')).toBe('saved');

  expect(await readOrigins(list.sheetId)).toEqual([{ work_email: firstEndpointId }]);
  await indexAll();
  expect(await readLeadOrigins(list.sheetId)).toEqual([{ work_email: firstEndpointId }]);
});

test('a detail stays found when the same text is typed, and not when another one is', async () => {
  const { columns, edit, sheetId } = await createFoundList(await createWorkspace(database));
  const { name, country, email, phone } = columns;

  await edit(email?.id, 'ada@acme.com');
  await edit(name?.id, ' ADA ');
  await edit(phone?.id, '+49302');
  expect(await readOrigins(sheetId)).toEqual([found]);

  await edit(email?.id, 'ada@example.com');
  await edit(name?.id, 'Ada Lane');
  expect(await readOrigins(sheetId)).toEqual([{ country: 'people_search' }]);

  await edit(country?.id, null);
  expect(await readOrigins(sheetId)).toEqual([{}]);
  await edit(country?.id, 'Germany');
  expect(await readOrigins(sheetId)).toEqual([{}]);
});

test('spaces that the index removes do not turn a found detail into an own one', async () => {
  const { columns, edit, sheetId } = await createFoundList(await createWorkspace(database));
  for (const space of ['\u00a0', '\u2007', '\u202f', '\u3000', '\ufeff']) {
    await edit(columns.email?.id, `${space}ada@acme.com${space}`);
    await edit(columns.name?.id, `Ada${space}`);
    expect(await readOrigins(sheetId)).toEqual([found]);
  }
  await indexAll();

  expect(await readLeadOrigins(sheetId)).toEqual([found]);
});

test('imported details are the own ones of the customer', async () => {
  const workspaceId = await createWorkspace(database);
  const { listId } = await importTestFile(database, {
    workspaceId,
    targets: [toField('name'), toField('work_email')],
    rows: toRows([['Ada', 'ada@acme.com']]),
  });
  await indexAll();

  expect(await readOrigins(listId)).toEqual([{}]);
  expect(await readLeadOrigins(listId)).toEqual([{}]);
});

test('a workflow copies the origin with the value', async () => {
  const workspaceId = await createWorkspace(database);
  const { rowId, sheetId } = await createFoundList(workspaceId);
  const targetSheetId = randomUUID();
  await createEmptyList(database, { workspaceId, requestId: targetSheetId, name: 'Target' });

  const result = await database.transaction((transaction) =>
    addLeadToList(transaction, { workspaceId, sheetId, rowId, targetSheetId }),
  );

  expect(result).toBe('added');
  expect(await readByField(targetSheetId, 'values')).toEqual([foundLead]);
  expect(await readOrigins(targetSheetId)).toEqual([found]);
});

test.each([true, false])('a saved search copies the origin, live: %s', async (isLive) => {
  const workspaceId = await createWorkspace(database);
  await createFoundList(workspaceId);
  await indexAll();

  expect(await readOrigins(await saveLeads(workspaceId, isLive))).toEqual([found]);
});

test('an origin that changes alone is a change, and reaches the saved search', async () => {
  const workspaceId = await createWorkspace(database);
  const { rowId, setOrigins, sheetId } = await createFoundList(workspaceId);
  await indexAll();
  const savedId = await saveLeads(workspaceId, true);
  await indexAll();

  await setOrigins({ 4: 'finder' });
  const changes = await database
    .select({ rowId: leadChanges.rowId })
    .from(leadChanges)
    .where(eq(leadChanges.sheetId, sheetId));
  expect(changes).toEqual([{ rowId }]);
  await indexAll();

  expect(await readOrigins(savedId)).toEqual([{ phone: 'finder' }]);
  await setOrigins({ 4: 'finder' });
  expect(await database.$count(leadChanges, eq(leadChanges.sheetId, sheetId))).toBe(0);
});

test('a member that follows another lead of the person takes its origins too', async () => {
  const workspaceId = await createWorkspace(database);
  const own = await createLeadList(database, {
    workspaceId,
    fields: foundFields,
    leads: [foundLead],
  });
  await indexAll();
  const savedId = await saveLeads(workspaceId, true);
  await createFoundList(workspaceId);
  await indexAll();
  expect(await readOrigins(savedId)).toEqual([{}]);

  await own.remove(0);
  await indexAll();

  expect(await database.$count(liveListLeads, eq(liveListLeads.sheetId, savedId))).toBe(1);
  expect(await readOrigins(savedId)).toEqual([found]);
});

test('a blank detail has no origin in the index', async () => {
  const workspaceId = await createWorkspace(database);
  const { rowId, sheetId } = await createFoundList(workspaceId);
  await database
    .update(sheetRows)
    .set({ values: { 1: 'Ada', 2: 'n/a', 3: ' ', 4: '+49301' } })
    .where(eq(sheetRows.id, rowId));
  await indexAll();

  expect(await readLeadOrigins(sheetId)).toEqual([{ name: 'people_search' }]);
});

test('a column that is deleted takes its origins along, and a new one starts without', async () => {
  const list = await createEnrichedList(database, { leads: [['Ada', 'Acme']] });
  const rowId = rowAt(list, 0);
  const run = await list.startRun();
  await openRun(database, run);
  await finishRow(database, { ...run, rowId }, 'found');
  await deleteColumn(database, { ...list.reference, columnId: list.columnId });
  await indexAll();
  expect(await readLeadOrigins(list.sheetId)).toEqual([{}]);

  const added = await ensureEnrichmentColumn(database, {
    ...{ ...list.reference, output: 'work_email' },
    inputs: [
      { name: 'name', columnId: list.nameColumnId },
      { name: 'company', columnId: list.companyColumnId },
    ],
  });
  const columnId = 'columnId' in added ? added.columnId : '';
  await editCell(database, { ...list.reference, rowId, columnId, value: 'own@acme.com' });
  await indexAll();

  expect(await readOrigins(list.sheetId)).toEqual([{ 'gone 3': firstEndpointId }]);
  expect(await readLeadOrigins(list.sheetId)).toEqual([{}]);
});

test('a column that gets lookups keeps the origins of its texts', async () => {
  const workspaceId = await createWorkspace(database);
  const { columns, sheetId } = await createFoundList(workspaceId);
  const company = takeFirst(
    await database
      .insert(sheetColumns)
      .values({ sheetId, key: 9, kind: 'text', name: 'Company', position: 9, field: 'company' })
      .returning({ id: sheetColumns.id }),
  );

  const result = await ensureEnrichmentColumn(database, {
    ...{ workspaceId, sheetId, output: 'work_email' },
    inputs: [
      { name: 'name', columnId: columns.name?.id ?? '' },
      { name: 'company', columnId: company.id },
    ],
  });

  expect(result).toMatchObject({ status: 'added', columnId: columns.email?.id });
  expect(await readOrigins(sheetId)).toEqual([found]);
});

test('origins are emptied with their values after 30 days, without a change', async () => {
  const workspaceId = await createWorkspace(database);
  const gone = await createFoundList(workspaceId);
  const kept = await createFoundList(workspaceId);
  const longAgo = new Date('2026-10-01T00:00:00Z');
  await database.update(sheetRows).set({ deletedAt: longAgo }).where(eq(sheetRows.id, gone.rowId));
  await database
    .update(sheetColumns)
    .set({ deletedAt: longAgo })
    .where(eq(sheetColumns.id, kept.columns.email?.id ?? ''));
  await indexAll();
  const before = new Date('2026-11-01T00:00:00Z');

  expect(await emptyDeletedValues(database, { before })).toBe(2);

  const read = async (rowId: string) =>
    takeFirst(
      await database
        .select({ origins: sheetRows.origins, values: sheetRows.values })
        .from(sheetRows)
        .where(eq(sheetRows.id, rowId)),
    );
  expect(await read(gone.rowId)).toEqual({ origins: {}, values: {} });
  expect((await read(kept.rowId)).origins).toEqual({ 1: 'people_search', 2: 'people_search' });
  expect(await database.$count(leadChanges, eq(leadChanges.sheetId, kept.sheetId))).toBe(0);
  expect(await emptyDeletedValues(database, { before })).toBe(0);
});
