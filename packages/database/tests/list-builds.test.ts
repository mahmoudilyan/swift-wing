import { randomUUID } from 'node:crypto';
import type { LeadField } from '@swift-wing/shared';
import { and, eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  addToDoNotContact,
  deleteList,
  findCredits,
  findListBuild,
  listRunningBuilds,
  savePeoplePage,
  startListBuild,
  stopListBuild,
} from '../src/index.ts';
import { indexWorkspaceChanges } from '../src/queries/index-changes.ts';
import { listColumns } from '../src/queries/list-columns.ts';
import {
  enrichedCells,
  leads,
  listBuilds,
  sheetColumns,
  sheetRows,
  sheets,
  workspaces,
} from '../src/schema/index.ts';
import { createLeadList, createWorkspace, listRowsByField } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import {
  describeBuild,
  describePeople,
  describePerson,
  peopleRules,
  readBuildMoney,
  savePage,
  startTestBuild,
} from './people-build.ts';

const database = await openTestDatabase();
const december = '2026-12-01';

async function listNames(sheetId: string) {
  return (await listRowsByField(database, sheetId)).map(({ name }) => name);
}

test('fills a new list page by page, and charges only the people it added', async () => {
  const workspaceId = await createWorkspace(database, 1_000_000);
  const { buildId, listId } = await startTestBuild(database, { workspaceId, peopleCount: 5 });
  expect(await readBuildMoney(database, workspaceId, buildId)).toEqual({
    status: 'running',
    addedCount: 0,
    build: [0, 5000],
    month: [0, 5000],
  });

  expect(await savePage(database, buildId, describePeople(1, 3))).toBe('running');
  expect(await readBuildMoney(database, workspaceId, buildId)).toMatchObject({
    addedCount: 3,
    build: [3000, 2000],
    month: [3000, 2000],
  });
  expect(await savePage(database, buildId, describePeople(3, 9))).toBe('finished');

  expect(await readBuildMoney(database, workspaceId, buildId)).toEqual({
    status: 'finished',
    addedCount: 5,
    build: [5000, 0],
    month: [5000, 0],
  });
  expect(await listNames(listId)).toEqual([1, 2, 3, 4, 5].map((n) => `Person ${String(n)}`));
  expect((await listRowsByField(database, listId))[0]).toEqual({
    name: 'Person 1',
    job_title: 'CEO',
    company: 'Company 1',
    industry: 'machinery',
    company_size: '201-500',
    linkedin_url: 'https://www.linkedin.com/in/person-1',
  });
  expect((await listColumns(database, listId)).map(({ field }) => field)).toEqual([
    'name',
    'job_title',
    'company',
    'company_domain',
    'country',
    'industry',
    'company_size',
    'linkedin_url',
  ] satisfies LeadField[]);
  const isStoredFromSize = and(eq(leads.sheetId, listId), eq(leads.companySize, 201));
  expect(await database.$count(leads, isStoredFromSize)).toBe(5);
  const credits = await findCredits(database, { workspaceId, month: december });
  expect(credits?.searchSpentMicros).toBe(5000);
});

test('releases the rest when there are fewer people than asked for', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startTestBuild(database, { workspaceId, peopleCount: 214 });

  const pages = { branchCount: 2, isLast: true };
  expect(await savePage(database, buildId, describePeople(1, 20), pages)).toBe('running');
  expect(await savePage(database, buildId, describePeople(15, 30), pages)).toBe('finished');

  expect(await readBuildMoney(database, workspaceId, buildId)).toEqual({
    status: 'finished',
    addedCount: 30,
    build: [30_000, 0],
    month: [30_000, 0],
  });
  const build = await findListBuild(database, { workspaceId, sheetId: listId });
  expect(Date.parse(build?.finishedAt ?? '')).not.toBeNaN();
  expect(build).toEqual({
    status: 'finished',
    addedCount: 30,
    requestedCount: 214,
    finishedAt: build?.finishedAt,
    companies: null,
  });
});

test('saves a page once, however often and however many at a time it is sent', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startTestBuild(database, { workspaceId });
  const page = {
    buildId,
    branch: 0,
    page: 1,
    branchCount: 1,
    people: describePeople(1, 10),
    isLast: false,
  };

  await Promise.all([1, 2, 3, 4].map(() => savePeoplePage(database, page)));
  expect(await savePeoplePage(database, page)).toBe('running');

  expect(await listNames(listId)).toHaveLength(10);
  expect(await readBuildMoney(database, workspaceId, buildId)).toMatchObject({
    addedCount: 10,
    build: [10_000, 90_000],
    month: [10_000, 90_000],
  });
});

test('leaves out people of any list and people who asked not to be contacted, as ticked', async () => {
  const workspaceId = await createWorkspace(database);
  await createLeadList(database, {
    workspaceId,
    leads: [{ name: 'Person 1', company: 'Company 1 GmbH' }],
  });
  await indexWorkspaceChanges(database, { workspaceId });
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'linkedin', key: 'person-2' }],
  });
  const people = [
    ...describePeople(1, 4),
    { ...describePerson(5), name: '' },
    { ...describePerson(6), company: '' },
  ];
  async function build(leaveOutKnown: boolean, leaveOutDoNotContact: boolean) {
    const { buildId, listId } = await startTestBuild(database, {
      workspaceId,
      leaveOutKnown,
      leaveOutDoNotContact,
    });
    await savePage(database, buildId, people, { isLast: true });
    return (await listNames(listId)).join();
  }

  expect(await build(true, true)).toBe('Person 3,Person 4');
  expect(await build(false, true)).toBe('Person 1,Person 3,Person 4');
  expect(await build(true, false)).toBe('Person 2');
  expect(await build(false, false)).toBe('Person 1,Person 2,Person 3,Person 4');
});

test('adds people to an existing list without repeating its own, also before it is indexed', async () => {
  const list = await createLeadList(database, {
    workspaceId: await createWorkspace(database),
    leads: [{ name: 'Person 1', company: 'Company 1' }],
  });
  const { workspaceId, sheetId } = list;
  await database
    .update(sheetColumns)
    .set({ kind: 'waterfall' })
    .where(eq(sheetColumns.name, 'job_title'));

  const { buildId, listId } = await startTestBuild(database, {
    workspaceId,
    destination: { listId: sheetId },
    leaveOutKnown: false,
  });
  await savePage(database, buildId, describePeople(1, 2), { isLast: true });

  expect(listId).toBe(sheetId);
  expect(await listNames(sheetId)).toEqual(['Person 1', 'Person 2']);
  expect(
    await database.select().from(enrichedCells).where(eq(enrichedCells.sheetId, sheetId)),
  ).toMatchObject([{ status: null }]);
});

test('answers a repeated request with the first build, and charges once', async () => {
  const workspaceId = await createWorkspace(database, 1_000_000);
  const request = describeBuild({ workspaceId });

  const results = await Promise.all([1, 2, 3].map(() => startListBuild(database, request)));

  expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
  const credits = await findCredits(database, { workspaceId, month: december });
  expect(credits?.reservedMicros).toBe(100_000);
  const stranger = await createWorkspace(database);
  expect(await startListBuild(database, { ...request, workspaceId: stranger })).toEqual({
    status: 'other_workspace',
  });
});

test('accepts exactly 8 of 20 simultaneous builds of 500 people with 4,000 credits', async () => {
  const workspaceId = await createWorkspace(database, 4_000_000);

  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      startListBuild(database, describeBuild({ workspaceId, peopleCount: 500 })),
    ),
  );

  expect(results.filter(({ status }) => status === 'started')).toHaveLength(8);
  expect(results.filter(({ status }) => status !== 'started')).toEqual(
    Array.from({ length: 12 }, () => ({ status: 'not_enough_credits', leftMicros: 0 })),
  );
  expect(await database.$count(sheets, eq(sheets.workspaceId, workspaceId))).toBe(8);
});

test('refuses a list that is live, deleted, of somebody else, or already filling', async () => {
  const workspaceId = await createWorkspace(database, 1_000_000);
  const { sheetId } = await createLeadList(database, { workspaceId, leads: [] });
  const destination = { listId: sheetId };
  const start = (request: Partial<Parameters<typeof describeBuild>[0]> = {}) =>
    startListBuild(database, describeBuild({ workspaceId, destination, ...request }));

  expect(await start({ workspaceId: await createWorkspace(database) })).toEqual({
    status: 'not_found',
  });
  expect(await start({ peopleCount: 1001 })).toEqual({
    status: 'not_enough_credits',
    leftMicros: 1_000_000,
  });
  const started = await Promise.all([start(), start(), start()]);
  expect(started.map(({ status }) => status).toSorted()).toEqual([
    'already_adding',
    'already_adding',
    'started',
  ]);
  await database
    .update(sheets)
    .set({ isLive: true, source: 'leads', rules: peopleRules })
    .where(eq(sheets.id, sheetId));
  expect(await start()).toEqual({ status: 'live_list' });
  await database.update(sheets).set({ deletedAt: new Date() }).where(eq(sheets.id, sheetId));
  expect(await start({ destination: { listId: randomUUID() } })).toEqual({ status: 'not_found' });
  expect(await start()).toEqual({ status: 'not_found' });
});

test('gives the credits back when the list is deleted, and adds nobody after it', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startTestBuild(database, { workspaceId });
  await savePage(database, buildId, describePeople(1, 10));

  await Promise.all([
    deleteList(database, { workspaceId, sheetId: listId }),
    savePage(database, buildId, describePeople(11, 20)),
  ]);

  const money = await readBuildMoney(database, workspaceId, buildId);
  expect(money).toMatchObject({ status: 'cancelled' });
  expect(money.build).toEqual([money.addedCount * 1000, 0]);
  expect(money.month).toEqual(money.build);
  expect(await savePage(database, buildId, describePeople(21, 30))).toBe('cancelled');
  expect(await database.$count(sheetRows, eq(sheetRows.sheetId, listId))).toBe(money.addedCount);
});

test('stops a build whose workspace is gone', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId } = await startTestBuild(database, { workspaceId });
  await database
    .update(workspaces)
    .set({ deletedAt: new Date() })
    .where(eq(workspaces.id, workspaceId));

  expect(await listRunningBuilds(database)).toContainEqual(
    expect.objectContaining({ id: buildId, isListDeleted: true }),
  );
  expect(await savePage(database, buildId, describePeople(1, 10))).toBe('cancelled');
});

test('keeps the people of a build that failed, and gives the rest back', async () => {
  const workspaceId = await createWorkspace(database);
  const { buildId, listId } = await startTestBuild(database, { workspaceId });
  await savePage(database, buildId, describePeople(1, 10));

  expect(await stopListBuild(database, buildId)).toBe('failed');
  expect(await stopListBuild(database, buildId)).toBe('failed');

  expect(await readBuildMoney(database, workspaceId, buildId)).toEqual({
    status: 'failed',
    addedCount: 10,
    build: [10_000, 0],
    month: [10_000, 0],
  });
  expect(await listNames(listId)).toHaveLength(10);
  expect(await database.$count(listBuilds, eq(listBuilds.status, 'failed'))).toBe(1);
});

test('stops at 50,000 leads in a list', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await createLeadList(database, { workspaceId, fields: ['name'], leads: [] });
  for (let start = 0; start < 49_998; start += 10_000) {
    await database.insert(sheetRows).values(
      Array.from({ length: Math.min(10_000, 49_998 - start) }, (_, index) => ({
        sheetId,
        position: start + index + 1,
        values: {},
      })),
    );
  }
  const { buildId } = await startTestBuild(database, {
    workspaceId,
    destination: { listId: sheetId },
  });

  expect(await savePage(database, buildId, describePeople(1, 10))).toBe('finished');

  expect(await readBuildMoney(database, workspaceId, buildId)).toMatchObject({ addedCount: 2 });
  expect(
    await startListBuild(
      database,
      describeBuild({ workspaceId, destination: { listId: sheetId } }),
    ),
  ).toEqual({ status: 'list_full' });
});
