import { randomUUID } from 'node:crypto';
import type { CompanyQuery, RuleGroup } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  dataSource,
  imports,
  leads,
  listBuilds,
  liveListLeads,
  people,
  peopleSearches,
  personKeys,
  sheetColumns,
  sheetRows,
  sheets,
} from '../src/schema/index.ts';
import { expectRefusal } from './expect-refusal.ts';
import { openTestDatabase } from './open-test-database.ts';
import { createSheetFixture } from './sheet-fixture.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

const rules: RuleGroup = {
  kind: 'group',
  id: 'all',
  match: 'all',
  rules: [{ kind: 'rule', id: 'a', field: 'job_title', operator: 'any_of', values: ['CEO'] }],
};

async function createPerson(workspaceId: string) {
  return takeFirst(
    await database.insert(people).values({ workspaceId }).returning({ id: people.id }),
  ).id;
}

function newBuild(sheetId: string): typeof listBuilds.$inferInsert {
  return {
    requestId: randomUUID(),
    sheetId,
    rules,
    leaveOutKnown: true,
    leaveOutDoNotContact: true,
    requestedCount: 10,
    priceMicros: 1000,
    usageMonth: '2026-12-01',
    reservedMicros: 10_000,
  };
}

const query: CompanyQuery = {
  technologies: ['salla'],
  without: [],
  match: 'any',
  countries: ['SA'],
  includeUnknownCountry: true,
  seenWithinDays: 180,
  contact: 'any',
  needsProducts: false,
};

const sources = [{ page: 1, pageSize: 100, cursor: null, isDone: false }];

test('a list is built from people or from companies, never from both or from nothing', async () => {
  const add = async (change: Partial<typeof listBuilds.$inferInsert>) => {
    const { sheetId } = await createSheetFixture(database);
    return database.insert(listBuilds).values({ ...newBuild(sheetId), ...change });
  };
  const companies = { kind: 'companies' as const, query, rules: null, sources };

  await expect(add(companies)).resolves.toBeDefined();
  await expect(add({})).resolves.toBeDefined();
  await expectRefusal(add({ rules: null }), 'list_builds_source');
  await expectRefusal(add({ query }), 'list_builds_source');
  await expectRefusal(add({ ...companies, rules }), 'list_builds_source');
  await expectRefusal(add({ ...companies, query: null }), 'list_builds_source');
  await expectRefusal(add({ ...companies, sources: [] }), 'list_builds_source');
  await expectRefusal(add({ sources }), 'list_builds_source');
});

test('limits what a build adds, charges and leaves out', async () => {
  const add = async (change: Partial<typeof listBuilds.$inferInsert>) => {
    const { sheetId } = await createSheetFixture(database);
    const build = { ...newBuild(sheetId), kind: 'companies' as const, query, rules: null, sources };
    return database.insert(listBuilds).values({ ...build, priceMicros: 2000, ...change });
  };

  await expect(add({ requestedCount: 50_000 })).resolves.toBeDefined();
  await expectRefusal(add({ requestedCount: 50_001 }), 'list_builds_count');
  await expectRefusal(add({ addedCount: 11, spentMicros: 22_000 }), 'list_builds_count');
  await expect(
    add({ addedCount: 3, spentMicros: 6000, unconfirmedCount: 3, goneCount: 7 }),
  ).resolves.toBeDefined();
  await expectRefusal(add({ addedCount: 3, spentMicros: 8000 }), 'list_builds_money');
  await expectRefusal(add({ costMicros: -1 }), 'list_builds_money');
  await expectRefusal(add({ unconfirmedCount: 1 }), 'list_builds_left_out');
  await expectRefusal(add({ goneCount: -1 }), 'list_builds_left_out');
});

test('allows one live column per field, and the field again once its column is deleted', async () => {
  const { sheetId, emailColumnId } = await createSheetFixture(database);
  const column = { sheetId, key: 3, kind: 'text' as const, name: 'Email', position: 3 };
  const add = () => database.insert(sheetColumns).values({ ...column, field: 'work_email' });

  await expectRefusal(add(), 'sheet_columns_one_per_field');
  await database
    .update(sheetColumns)
    .set({ deletedAt: new Date() })
    .where(eq(sheetColumns.id, emailColumnId));

  await expect(add()).resolves.toBeDefined();
});

test('allows a live list only with rules on own leads', async () => {
  const { workspaceId } = await createSheetFixture(database);
  const live = { workspaceId, name: 'Live', isLive: true };

  await expectRefusal(database.insert(sheets).values({ ...live, source: 'leads' }), 'sheets_live');
  await expectRefusal(
    database.insert(sheets).values({ ...live, source: 'people_search', rules }),
    'sheets_live',
  );
  await expect(
    database.insert(sheets).values({ ...live, source: 'leads', rules }),
  ).resolves.toBeDefined();
});

test('holds a copied lead once in a list, also when two copies arrive together', async () => {
  const { sheetId } = await createSheetFixture(database, { rowCount: 1 });
  const leadId = randomUUID();

  const copies = await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      database
        .insert(sheetRows)
        .values({ sheetId, leadId, position: index + 2 })
        .onConflictDoNothing()
        .returning({ id: sheetRows.id }),
    ),
  );
  const [copy] = copies.flat();

  expect(copies.flat()).toHaveLength(1);
  await database
    .update(sheetRows)
    .set({ deletedAt: new Date() })
    .where(eq(sheetRows.id, copy?.id ?? ''));
  await expect(
    database.insert(sheetRows).values({ sheetId, leadId, position: 20 }),
  ).resolves.toBeDefined();
});

test('records an import request once', async () => {
  const { sheetId } = await createSheetFixture(database);
  const request = {
    requestId: randomUUID(),
    sheetId,
    fileName: 'leads.csv',
    columns: ['Name'],
    importedCount: 1,
    rejectedCount: 0,
  };
  await database.insert(imports).values(request);

  await expectRefusal(database.insert(imports).values(request), 'imports_requestId_unique');
});

test('refuses a lead that mixes workspaces', async () => {
  const mine = await createSheetFixture(database, { rowCount: 1 });
  const theirs = await createSheetFixture(database, { rowCount: 1 });
  const lead = {
    workspaceId: mine.workspaceId,
    sheetId: mine.sheetId,
    rowId: takeFirst(mine.rowIds),
    personId: await createPerson(mine.workspaceId),
  };

  await expectRefusal(
    database.insert(leads).values({ ...lead, personId: await createPerson(theirs.workspaceId) }),
    'leads_workspace_id_person_id_people_workspace_id_id_fk',
  );
  await expectRefusal(
    database.insert(leads).values({ ...lead, workspaceId: theirs.workspaceId }),
    'leads_workspace_id_sheet_id_sheets_workspace_id_id_fk',
  );
  await expectRefusal(
    database.insert(leads).values({ ...lead, rowId: takeFirst(theirs.rowIds) }),
    'leads_sheet_id_row_id_sheet_rows_sheet_id_id_fk',
  );
  await expect(database.insert(leads).values(lead)).resolves.toBeDefined();
});

test('gives a key to one person in a workspace', async () => {
  const mine = await createSheetFixture(database);
  const theirs = await createSheetFixture(database);
  const key = { kind: 'email' as const, key: 'ada@example.com' };
  const add = async (workspaceId: string) =>
    database
      .insert(personKeys)
      .values({ ...key, workspaceId, personId: await createPerson(workspaceId) });
  await add(mine.workspaceId);
  await add(theirs.workspaceId);

  await expectRefusal(add(mine.workspaceId), 'person_keys_workspace_id_kind_key_pk');
  await expectRefusal(
    database.insert(personKeys).values({
      kind: 'linkedin',
      key: 'ada',
      workspaceId: mine.workspaceId,
      personId: await createPerson(theirs.workspaceId),
    }),
    'person_keys_workspace_id_person_id_people_workspace_id_id_fk',
  );
});

test('holds a person once in a live list and keeps them while they are in it', async () => {
  const { workspaceId, sheetId, rowIds } = await createSheetFixture(database, { rowCount: 2 });
  const personId = await createPerson(workspaceId);
  const [first = '', second = ''] = rowIds;
  const member = { sheetId, personId, sourceRowId: randomUUID() };
  await database.insert(liveListLeads).values({ ...member, rowId: first });

  await expectRefusal(
    database.insert(liveListLeads).values({ ...member, rowId: second }),
    'live_list_leads_sheet_id_person_id_pk',
  );
  await expectRefusal(
    database.delete(people).where(eq(people.id, personId)),
    'live_list_leads_person_id_people_id_fk',
  );
});

test('refuses a finished search without its answer', async () => {
  const { workspaceId } = await createSheetFixture(database);

  await expectRefusal(
    database
      .insert(peopleSearches)
      .values({ workspaceId, queryHash: 'hash', rules, status: 'done', matchCount: 3 }),
    'people_searches_done',
  );
});

test('builds a list once per request and once at a time', async () => {
  const { sheetId } = await createSheetFixture(database);
  const other = await createSheetFixture(database);
  const build = newBuild(sheetId);
  await database.insert(listBuilds).values(build);

  await expectRefusal(
    database.insert(listBuilds).values({ ...build, sheetId: other.sheetId }),
    'list_builds_requestId_unique',
  );
  await expectRefusal(
    database.insert(listBuilds).values(newBuild(sheetId)),
    'list_builds_one_running',
  );
});

test('charges exactly the people a build added', async () => {
  const { sheetId } = await createSheetFixture(database);
  const { id } = takeFirst(
    await database.insert(listBuilds).values(newBuild(sheetId)).returning({ id: listBuilds.id }),
  );
  const change = (values: Partial<typeof listBuilds.$inferInsert>) =>
    database.update(listBuilds).set(values).where(eq(listBuilds.id, id));

  await expectRefusal(change({ addedCount: 4 }), 'list_builds_money');
  await expectRefusal(change({ spentMicros: 1000 }), 'list_builds_money');
  await expectRefusal(change({ reservedMicros: -1 }), 'list_builds_money');
  await expectRefusal(change({ addedCount: 11, spentMicros: 11_000 }), 'list_builds_count');
  await expectRefusal(change({ usageMonth: '2026-12-02' }), 'list_builds_month');
  await expectRefusal(change({ status: 'finished' }), 'list_builds_closed');
  await expect(
    change({ status: 'finished', addedCount: 4, spentMicros: 4000, reservedMicros: 0 }),
  ).resolves.toBeDefined();
});

test('holds one data source for the server', async () => {
  const source = { mode: 'sample' as const, seenAt: new Date() };
  await database.insert(dataSource).values(source);

  await expectRefusal(database.insert(dataSource).values(source), 'data_source_pkey');
  await expectRefusal(
    database.insert(dataSource).values({ ...source, id: 2 }),
    'data_source_single',
  );
  await expectRefusal(
    database.update(dataSource).set({ problem: 'daily_cap' }),
    'data_source_problem_at',
  );
});
