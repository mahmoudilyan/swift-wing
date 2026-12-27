import { randomUUID } from 'node:crypto';
import type { LeadField, RuleGroup } from '@swift-wing/shared';
import { leadFields } from '@swift-wing/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { indexLeadChanges } from '../src/queries/index-changes.ts';
import { createLeadList as createListOfLeads } from '../src/queries/live-lists.ts';
import type { NewLeadList } from '../src/queries/live-lists.ts';
import {
  events,
  leadChanges,
  leads,
  liveListLeads,
  people,
  sheetColumns,
  sheetRows,
  sheets,
  sheetStats,
} from '../src/schema/index.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();

function having(field: LeadField, ...values: string[]): RuleGroup {
  const rule = { kind: 'rule' as const, id: 'a', field, operator: 'any_of' as const, values };
  return { kind: 'group', id: 'top', match: 'all', rules: [rule] };
}

const ceos = having('job_title', 'CEO');

async function indexAll() {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}

async function createLive(workspaceId: string, request: Partial<NewLeadList> = {}) {
  const result = await createListOfLeads(database, {
    workspaceId,
    requestId: randomUUID(),
    name: 'CEOs',
    rules: ceos,
    isLive: true,
    ...request,
  });
  if (result.status !== 'created') {
    throw new Error(`The list was refused: ${result.status}`);
  }
  return result.listId;
}

async function listNames(sheetId: string) {
  return (await listRowsByField(database, sheetId)).map(({ name }) => name);
}

function listLiveRows(sheetId: string) {
  return database
    .select({ id: sheetRows.id, leadId: sheetRows.leadId, updatedAt: sheetRows.updatedAt })
    .from(sheetRows)
    .where(and(eq(sheetRows.sheetId, sheetId), isNull(sheetRows.deletedAt)))
    .orderBy(asc(sheetRows.position));
}

const ada = { name: 'Ada', job_title: 'CEO', work_email: 'ada@acme.com' };
const bob = { name: 'Bob', job_title: 'CEO', work_email: 'bob@birch.com' };

test('holds the ten fields of every lead that matches, oldest first', async () => {
  const workspaceId = await createWorkspace(database);
  await createLeadList(database, {
    workspaceId,
    fields: ['name', 'job_title', 'company_size', 'country'],
    leads: [
      { name: 'Ada', job_title: 'CEO', company_size: '201-500', country: 'DE' },
      { name: 'Cleo', job_title: 'CTO' },
      { name: 'Bob', job_title: 'ceo', company_size: 'n/a' },
    ],
  });
  await indexAll();

  const listId = await createLive(workspaceId);

  const columns = await database
    .select({ field: sheetColumns.field })
    .from(sheetColumns)
    .where(eq(sheetColumns.sheetId, listId))
    .orderBy(asc(sheetColumns.position));
  expect(columns.map(({ field }) => field)).toEqual([...leadFields]);
  expect(await listRowsByField(database, listId)).toEqual([
    { name: 'Ada', job_title: 'CEO', company_size: '201-500', country: 'Germany' },
    { name: 'Bob', job_title: 'ceo' },
  ]);
  expect(
    await database.select().from(sheetStats).where(eq(sheetStats.sheetId, listId)),
  ).toMatchObject([{ leadCount: 2, emailCount: 0 }]);
});

test('follows leads that start to match, stop matching, change or go', async () => {
  const workspaceId = await createWorkspace(database);
  const source = await createLeadList(database, {
    workspaceId,
    leads: [ada, { name: 'Cleo', job_title: 'CTO' }, bob],
  });
  await indexAll();
  const listId = await createLive(workspaceId);
  const [adaRow] = await listLiveRows(listId);

  await source.edit(0, { ...ada, name: 'Ada Example' });
  await source.edit(1, { name: 'Cleo', job_title: 'CEO' });
  await source.remove(2);
  await indexAll();

  expect(await listNames(listId)).toEqual(['Ada Example', 'Cleo']);
  expect((await listLiveRows(listId))[0]?.id).toBe(adaRow?.id);
  const recorded = await database
    .select({ kind: events.kind, total: sql`cardinality(${events.rowIds})`.mapWith(Number) })
    .from(events)
    .where(eq(events.sheetId, listId))
    .orderBy(asc(events.id));
  expect(recorded.map(({ kind }) => kind).toSorted()).toEqual([
    'lead_joined_list',
    'lead_joined_list',
    'lead_left_list',
  ]);
});

test('has a person of three lists once, and keeps the row when its list goes', async () => {
  const workspaceId = await createWorkspace(database);
  const sources = await Promise.all(
    [1, 2, 3].map(() => createLeadList(database, { workspaceId, leads: [ada] })),
  );
  await indexAll();
  const listId = await createLive(workspaceId);
  const before = await listLiveRows(listId);
  expect(before).toHaveLength(1);

  const member = takeFirst(
    await database.select().from(liveListLeads).where(eq(liveListLeads.sheetId, listId)),
  );
  const used = sources.find(({ rowIds }) => rowIds.includes(member.sourceRowId));
  await used?.remove(0);
  await indexAll();

  const after = await listLiveRows(listId);
  expect(after.map(({ id }) => id)).toEqual(before.map(({ id }) => id));
  const moved = takeFirst(
    await database.select().from(liveListLeads).where(eq(liveListLeads.sheetId, listId)),
  );
  expect(moved.sourceRowId).not.toBe(member.sourceRowId);
});

test('writes nothing when nothing changed', async () => {
  const workspaceId = await createWorkspace(database);
  const source = await createLeadList(database, { workspaceId, leads: [ada, bob] });
  await indexAll();
  const listId = await createLive(workspaceId);
  await indexAll();
  const read = async () => ({
    rows: await listLiveRows(listId),
    stats: await database.select().from(sheetStats).where(eq(sheetStats.sheetId, listId)),
    events: await database.$count(events, eq(events.sheetId, listId)),
  });
  const before = await read();

  await source.edit(0, { ...ada, linkedin_url: '' });
  await indexAll();

  expect(await read()).toEqual(before);
  expect(await database.$count(leadChanges, eq(leadChanges.sheetId, listId))).toBe(0);
});

test('joins two members into one when their people turn out to be the same', async () => {
  const workspaceId = await createWorkspace(database);
  const source = await createLeadList(database, {
    workspaceId,
    leads: [ada, { name: 'A. Example', job_title: 'CEO', linkedin_url: 'linkedin.com/in/ada' }],
  });
  await indexAll();
  const listId = await createLive(workspaceId);
  expect(await listNames(listId)).toHaveLength(2);

  await source.edit(0, { ...ada, linkedin_url: 'linkedin.com/in/ada' });
  await indexAll();

  expect(await listNames(listId)).toEqual(['Ada']);
  expect(await database.$count(people, eq(people.workspaceId, workspaceId))).toBe(1);
});

test('keeps the lead ID of the source, unless another row already has it', async () => {
  const workspaceId = await createWorkspace(database);
  const source = await createLeadList(database, { workspaceId, leads: [ada] });
  const leadId = takeFirst(await listLiveRows(source.sheetId)).leadId;
  const copy = await createLeadList(database, { workspaceId, leads: [bob] });
  await database.update(sheetRows).set({ leadId }).where(eq(sheetRows.sheetId, copy.sheetId));
  await indexAll();

  const rows = await listLiveRows(await createLive(workspaceId));

  expect(rows).toHaveLength(2);
  expect(rows.filter((row) => row.leadId === leadId)).toHaveLength(1);
});

test('copies leads once into an ordinary list', async () => {
  const workspaceId = await createWorkspace(database);
  const source = await createLeadList(database, { workspaceId, leads: [ada] });
  await indexAll();
  const listId = await createLive(workspaceId, { isLive: false });

  await source.remove(0);
  await indexAll();

  expect(await listNames(listId)).toEqual(['Ada']);
  expect(
    takeFirst(await database.select().from(sheets).where(eq(sheets.id, listId))),
  ).toMatchObject({ source: 'leads', isLive: false, rules: ceos });
  expect(await database.$count(leads, eq(leads.sheetId, listId))).toBe(1);
});

test('creates one list for a repeated request, and none for another workspace', async () => {
  const workspaceId = await createWorkspace(database);
  const requestId = randomUUID();

  const ids = await Promise.all([1, 2, 3].map(() => createLive(workspaceId, { requestId })));

  expect(new Set(ids)).toEqual(new Set([requestId]));
  await expect(createLive(await createWorkspace(database), { requestId })).rejects.toThrow(
    'other_workspace',
  );
});

test('never holds leads of another workspace', async () => {
  const workspaceId = await createWorkspace(database);
  const strangers = await createWorkspace(database);
  await createLeadList(database, { workspaceId: strangers, leads: [ada] });
  await indexAll();
  const listId = await createLive(workspaceId);

  await createLeadList(database, { workspaceId: strangers, leads: [bob] });
  await indexAll();

  expect(await listNames(listId)).toEqual([]);
});
