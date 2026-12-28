import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { addToDoNotContact, indexWorkspaceChanges, readAudienceLeads } from '../src/index.ts';
import {
  audienceAdditions,
  emailChecks,
  enrichedCells,
  lookups,
  runs,
  sheetColumns,
  sheets,
  waterfallVersions,
} from '../src/schema/index.ts';
import { createAudience } from './audience-fixture.ts';
import { describeCompany, saveCompanies, startCompanyBuild } from './company-build.ts';
import { createLeadList, createWorkspace } from './lead-list.ts';
import type { TestLead } from './lead-list.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const fields = ['name', 'work_email', 'phone'] as const;

function createList(workspaceId: string, leads: readonly TestLead[], name = 'Leads') {
  return createLeadList(database, { workspaceId, name, fields, leads });
}

type Options = Partial<Parameters<typeof readAudienceLeads>[1]>;

async function readAll(workspaceId: string, sheetId: string | null, options: Options = {}) {
  const found = [];
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof readAudienceLeads>> = await readAudienceLeads(database, {
      workspaceId,
      sheetId,
      after,
      limit: 2,
      findsOwnDetails: false,
      ...options,
    });
    found.push(...page.leads);
    after = page.next;
  } while (after !== null);
  return found;
}

const nameOf = ({ lead }: { lead: { name: string | null } }) => lead.name;

test('reads the live leads of a list and those added by workflows, once each', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createList(workspaceId, [{ name: 'A' }, { name: 'B' }, { name: 'C' }]);
  const other = await createList(workspaceId, [{ name: 'D' }, { name: 'E' }], 'Others');
  const { audienceId } = await createAudience(database, workspaceId, list.sheetId);
  const [first, second] = other.rowIds;
  await database.insert(audienceAdditions).values(
    [first, second, first, takeFirst(list.rowIds)].map((rowId = '') => ({
      audienceId,
      rowId,
      workflowId: randomUUID(),
    })),
  );
  await list.remove(1);

  const read = async () =>
    (await readAll(workspaceId, list.sheetId, { audienceId })).map(nameOf).toSorted();
  expect(await read()).toEqual(['A', 'C', 'D', 'E']);

  await other.remove(1);
  expect(await read()).toEqual(['A', 'C', 'D']);
  await database.update(sheets).set({ deletedAt: new Date() }).where(eq(sheets.id, other.sheetId));
  expect(await read()).toEqual(['A', 'C']);
  expect((await readAll(workspaceId, list.sheetId, { includesDeleted: true })).map(nameOf)).toEqual(
    ['A', 'B', 'C'],
  );
});

test('marks people who asked not to be contacted, in this workspace only', async () => {
  const workspaceId = await createWorkspace(database);
  const leads = [{ work_email: 'ada@kestrel.example' }, { work_email: 'tom@kestrel.example' }];
  const list = await createList(workspaceId, leads);
  const other = await createWorkspace(database);
  const theirs = await createList(other, leads);
  await addToDoNotContact(database, {
    workspaceId,
    leadKeys: [{ kind: 'email', key: 'ada@kestrel.example' }],
  });
  const read = async (id: string, sheetId: string) =>
    (await readAll(id, sheetId)).map(({ isOptedOut }) => isOptedOut);
  expect(await read(workspaceId, list.sheetId)).toEqual([true, false]);
  expect(await read(other, theirs.sheetId)).toEqual([false, false]);
});

async function findValue(
  list: Awaited<ReturnType<typeof createList>>,
  { index, field, value }: { index: number; field: 'phone' | 'work_email'; value: string },
) {
  const { sheetId } = list;
  const columns = await database
    .select()
    .from(sheetColumns)
    .where(eq(sheetColumns.sheetId, sheetId));
  const columnId = columns.find((column) => column.field === field)?.id ?? '';
  const version = takeFirst(
    await database
      .insert(waterfallVersions)
      .values({ sheetId, columnId, number: 1, output: 'work_email' })
      .returning({ id: waterfallVersions.id }),
  );
  const run = takeFirst(
    await database
      .insert(runs)
      .values({
        sheetId,
        versionId: version.id,
        columnName: field,
        kind: 'full',
        status: 'finished',
      })
      .returning({ id: runs.id }),
  );
  const rowId = takeFirst(list.rowIds.slice(index));
  await database.insert(enrichedCells).values({
    sheetId,
    rowId,
    columnId,
    status: 'found',
    runId: run.id,
    valueRunId: run.id,
  });
  await database.insert(lookups).values({
    runId: run.id,
    endpointId: 'finder',
    inputHash: randomUUID(),
    pass: 1,
    status: 'found',
    ownerRowId: rowId,
    usageMonth: '2026-08-01',
    tokenFingerprint: 'token',
    reservedMicros: 0,
    costMicros: 0,
    costSource: 'treg',
    value,
  });
}

test('tells details people gave from those Swiftwing found, also in copies', async () => {
  const workspaceId = await createWorkspace(database);
  const list = await createList(workspaceId, [
    { work_email: 'Own@kestrel.example', phone: '+49 30 1234567' },
    { work_email: 'found@kestrel.example', phone: '+49 30 7654321' },
    { work_email: 'checked@kestrel.example' },
  ]);
  await findValue(list, { index: 1, field: 'work_email', value: 'Found@kestrel.example' });
  const phones = await createList(workspaceId, [{ phone: '+49 30 7654321' }], 'Phones');
  await findValue(phones, { index: 0, field: 'phone', value: '+49307654321' });
  await database
    .insert(emailChecks)
    .values({ workspaceId, email: 'checked@kestrel.example', verification: 'verified' });

  const own = async (sheetId: string) =>
    (await readAll(workspaceId, sheetId, { findsOwnDetails: true })).map(
      ({ isEmailOwn, isPhoneOwn }) => [isEmailOwn, isPhoneOwn],
    );
  expect(await own(list.sheetId)).toEqual([
    [true, true],
    [false, false],
    [false, true],
  ]);

  const copy = await createList(
    workspaceId,
    [
      { work_email: 'own@kestrel.example', phone: '+49 30 1234567' },
      { work_email: 'found@kestrel.example' },
      { work_email: 'unknown@kestrel.example' },
    ],
    'From leads',
  );
  await database.update(sheets).set({ source: 'leads' }).where(eq(sheets.id, copy.sheetId));
  await indexWorkspaceChanges(database, { workspaceId });
  expect(await own(copy.sheetId)).toEqual([
    [true, false],
    [false, false],
    [false, false],
  ]);
});

test('takes the contacts of a store for found ones, in every list', async () => {
  const workspaceId = await createWorkspace(database);
  const own = await createList(workspaceId, [
    { name: 'A', work_email: 'a@kestrel.example', phone: '+44 20 7946 0101' },
    { work_email: 'sales@shop-1.example', phone: '0044 20' },
    { name: 'C', work_email: 'c@kestrel.example', phone: '+966 50 000 0101' },
  ]);
  const { buildId } = await startCompanyBuild(database, {
    workspaceId,
    destination: { listId: own.sheetId },
    leaveOutKnown: false,
  });
  await indexWorkspaceChanges(database, { workspaceId });
  const stores = [describeCompany(1), describeCompany(2)];
  await saveCompanies(database, buildId, stores, { isLast: true });

  const found = await readAll(workspaceId, own.sheetId, { findsOwnDetails: true });
  expect(found.map(({ isEmailOwn, isPhoneOwn }) => [isEmailOwn, isPhoneOwn])).toEqual([
    [true, true],
    [false, true],
    [true, false],
    [false, false],
    [false, false],
  ]);
});
