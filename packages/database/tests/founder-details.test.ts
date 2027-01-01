import { randomUUID } from 'node:crypto';
import { peopleSearchOrigin } from '@swift-wing/shared';
import type { ColumnOutput, RuleGroup } from '@swift-wing/shared';
import { eq } from 'drizzle-orm';
import { expect, test } from 'vitest';
import {
  createEmptyList,
  ensureEnrichmentColumn,
  indexLeadChanges,
  listLiveColumns,
  purgeLists,
  readAudienceLeads,
  renameColumn,
  saveAttemptOutcome,
  saveCellResult,
  settleLookup,
  startColumnRun,
} from '../src/index.ts';
import { addColumns } from '../src/queries/list-columns.ts';
import { createLeadList as createListOfLeads } from '../src/queries/live-lists.ts';
import { addLeadToList } from '../src/queries/move-lead.ts';
import { leads, lookups, runs, sheetRows, sheets } from '../src/schema/index.ts';
import { createWorkspace, noGroups, openRun, reserveFirst } from './enriched-list.ts';
import { importTestFile, toField, toRows } from './import-file.ts';
import { openTestDatabase } from './open-test-database.ts';
import { takeFirst } from './take-first.ts';

const database = await openTestDatabase();
const nameSource = 'quickenrich.people.search';
const emailSource = 'forager.people.email.find.personal';
const founder = {
  founder_name: 'Ada Lane',
  founder_linkedin: 'https://www.linkedin.com/in/ada-lane',
  personal_email: 'ada@gmail.com',
} as const;
const founderOrigins = {
  founder_name: nameSource,
  founder_linkedin: nameSource,
  personal_email: emailSource,
};
type FounderOutput = keyof typeof founder;

const noors: RuleGroup = {
  ...{ kind: 'group', id: 'all', match: 'all' },
  rules: [{ kind: 'rule', id: 'store', field: 'company', operator: 'any_of', values: ['Noor'] }],
};

async function readCells(sheetId: string) {
  const columns = await listLiveColumns(database, sheetId);
  const rows = await database
    .select()
    .from(sheetRows)
    .where(eq(sheetRows.sheetId, sheetId))
    .orderBy(sheetRows.position);
  const name = (cells: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(cells).map(([key, text]) => {
        const column = columns.find((one) => String(one.key) === key);
        return [column?.field ?? column?.name ?? key, text];
      }),
    );
  return rows.map(({ origins, values }) => ({ origins: name(origins), values: name(values) }));
}

async function indexAll() {
  while ((await indexLeadChanges(database)).hasMore) {
    await Promise.resolve();
  }
}

async function findFounder(
  workspaceId: string,
  outcomes: Partial<Record<FounderOutput, 'accepted' | 'rejected'>> = {},
) {
  const { listId: sheetId } = await importTestFile(database, {
    workspaceId,
    targets: [toField('company'), toField('company_domain')],
    rows: toRows([['Noor', 'noor.example']]),
  });
  const reference = { workspaceId, sheetId };
  const { id: rowId } = takeFirst(
    await database.select().from(sheetRows).where(eq(sheetRows.sheetId, sheetId)),
  );

  async function find(output: FounderOutput, input: ColumnOutput, endpointId: string) {
    const columns = await listLiveColumns(database, sheetId);
    const added = await ensureEnrichmentColumn(database, {
      ...{ ...reference, output },
      inputs: [
        {
          name: input === 'company_domain' ? 'domain' : 'linkedin_url',
          columnId: columns.find(({ field }) => field === input)?.id ?? '',
        },
      ],
    });
    const started = await startColumnRun(database, {
      ...reference,
      columnId: 'columnId' in added ? added.columnId : '',
      selection: { kind: 'all' },
      include: noGroups,
      limitMicros: 1_000_000,
    });
    if (started.status !== 'started') {
      throw new Error(started.status);
    }
    const run = { workspaceId, runId: started.runId };
    await openRun(database, run);
    const cell = { ...run, rowId };
    const value = founder[output];
    const lookupId = await reserveFirst(database, cell, { endpointId });
    await settleLookup(database, {
      ...{ ...cell, lookupId },
      answer: { status: 'found', costMicros: 0, value },
    });
    const outcome = outcomes[output] ?? 'accepted';
    await saveAttemptOutcome(database, { ...cell, pass: 1, position: 1, outcome });
    await saveCellResult(database, {
      ...cell,
      result: outcome === 'accepted' ? { status: 'found', value, endpointId } : { status: 'error' },
    });
    await database.update(runs).set({ status: 'finished' }).where(eq(runs.id, run.runId));
  }

  await find('founder_name', 'company_domain', nameSource);
  await find('founder_linkedin', 'company_domain', nameSource);
  await find('personal_email', 'founder_linkedin', emailSource);
  return { ...reference, rowId };
}

async function importPeople(workspaceId: string, people: readonly (readonly string[])[]) {
  const { listId } = await importTestFile(database, {
    workspaceId,
    targets: [toField('name'), toField('work_email'), toField('company')],
    rows: toRows(people),
  });
  return listId;
}

async function openTarget(workspaceId: string) {
  const targetSheetId = randomUUID();
  await createEmptyList(database, { workspaceId, requestId: targetSheetId, name: 'Target' });
  return targetSheetId;
}

async function purgeList(workspaceId: string, sheetId: string) {
  await database
    .update(sheets)
    .set({ deletedAt: new Date('2020-01-01') })
    .where(eq(sheets.id, sheetId));
  await purgeLists(database, { before: new Date('2021-01-01') });
  const left = await database
    .select({ id: lookups.id })
    .from(lookups)
    .innerJoin(runs, eq(runs.id, lookups.runId))
    .innerJoin(sheets, eq(sheets.id, runs.sheetId))
    .where(eq(sheets.workspaceId, workspaceId));
  expect(left).toEqual([]);
}

test('a workflow copies the founder into no name and no email, and keeps the sources', async () => {
  const workspaceId = await createWorkspace(database);
  const source = await findFounder(workspaceId);
  const columns = await listLiveColumns(database, source.sheetId);
  const rename = (output: FounderOutput, name: string) =>
    renameColumn(database, {
      ...{ workspaceId, sheetId: source.sheetId, name },
      columnId: columns.find(({ field }) => field === output)?.id ?? '',
    });
  await rename('founder_name', 'Name');
  await rename('personal_email', 'Work email');
  const targetSheetId = await openTarget(workspaceId);
  const copy = () =>
    database.transaction((transaction) => addLeadToList(transaction, { ...source, targetSheetId }));
  await database.transaction((transaction) =>
    addColumns(transaction, targetSheetId, [
      { name: 'Phone', field: 'phone' },
      { name: 'Country', field: 'country' },
      { name: 'Founder', field: 'founder_name' },
      { name: 'Personal email', field: 'personal_email' },
    ]),
  );

  expect(await copy()).toBe('added');

  const [copied] = await readCells(targetSheetId);
  expect(copied).toEqual({
    values: {
      ...{ company: 'Noor', company_domain: 'noor.example' },
      ...{ founder_name: founder.founder_name, personal_email: founder.personal_email },
    },
    origins: { founder_name: nameSource, personal_email: emailSource },
  });
});

test('neither a saved search nor an audience reads the founder as the lead', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await findFounder(workspaceId);
  await indexAll();
  const saved = await createListOfLeads(database, {
    ...{ workspaceId, requestId: randomUUID(), name: 'Noor', isLive: true, rules: noors },
  });
  const savedId = 'listId' in saved ? saved.listId : '';

  expect((await readCells(sheetId)).map(({ origins }) => origins)).toEqual([founderOrigins]);
  const stored = await database.select().from(leads).where(eq(leads.sheetId, sheetId));
  expect(stored).toMatchObject([{ name: null, workEmail: null, phone: null, origins: {} }]);
  expect(await readCells(savedId)).toEqual([
    { values: { company: 'Noor', company_domain: 'noor.example' }, origins: {} },
  ]);
  for (const listId of [sheetId, savedId]) {
    const read = await readAudienceLeads(database, {
      ...{ workspaceId, sheetId: listId, after: null, limit: 10, findsOwnDetails: true },
    });
    expect(read.leads.map(({ lead }) => lead)).toMatchObject([
      { name: null, work_email: null, phone: null, country: null, agreed_to_ads_on: null },
    ]);
  }
});

test('a founder name or personal email that comes back in a file keeps its source', async () => {
  const workspaceId = await createWorkspace(database);
  await findFounder(workspaceId);
  const people = [
    ['Ada Lane', 'ada@lane.example', 'Noor'],
    ['ADA  lane', 'Ada@Gmail.com', 'Noor Two'],
    ['Bob', 'bob@gmail.com', 'Birch'],
    ['ada@gmail.com', 'Ada Lane', 'Mixed'],
  ];
  const expected = [{ name: nameSource }, { name: nameSource, work_email: emailSource }, {}, {}];

  const listId = await importPeople(workspaceId, people);

  const read = async (sheetId: string) => (await readCells(sheetId)).map(({ origins }) => origins);
  expect(await read(listId)).toEqual(expected);
  await indexAll();
  const stored = await database
    .select({ origins: leads.origins })
    .from(leads)
    .innerJoin(sheetRows, eq(sheetRows.id, leads.rowId))
    .where(eq(leads.sheetId, listId))
    .orderBy(sheetRows.position);
  expect(stored.map(({ origins }) => origins)).toEqual(expected);
  const stranger = await importPeople(await createWorkspace(database), people);
  expect(await read(stranger)).toEqual([{}, {}, {}, {}]);
});

test('an answer that was refused is no source', async () => {
  const workspaceId = await createWorkspace(database);
  await findFounder(workspaceId, { personal_email: 'rejected' });

  const listId = await importPeople(workspaceId, [['Bob', 'ada@gmail.com', 'Noor']]);

  expect((await readCells(listId)).map(({ origins }) => origins)).toEqual([{}]);
});

test.each([
  {
    kind: 'founder columns',
    columns: [
      { name: 'Founder name', field: 'founder_name' },
      { name: 'Personal email', field: 'personal_email' },
    ] as const,
  },
  {
    kind: 'columns of its own with the same names',
    columns: [
      { name: 'Founder name', field: null },
      { name: 'Personal email', field: null },
    ] as const,
  },
])('a copy in $kind keeps the source after the list of the lookup is gone', async ({ columns }) => {
  const workspaceId = await createWorkspace(database);
  const source = await findFounder(workspaceId);
  const targetSheetId = await openTarget(workspaceId);
  await database.transaction((transaction) => addColumns(transaction, targetSheetId, columns));
  await database.transaction((transaction) =>
    addLeadToList(transaction, { ...source, targetSheetId }),
  );
  await purgeList(workspaceId, source.sheetId);
  const people = [
    ['ADA  lane', 'Ada@gmail.com', 'Noor'],
    ['Bob', 'bob@gmail.com', 'Birch'],
  ];

  const listId = await importPeople(workspaceId, people);

  const read = async (sheetId: string) => (await readCells(sheetId)).map(({ origins }) => origins);
  expect(await read(listId)).toEqual([{ name: nameSource, work_email: emailSource }, {}]);
  const stranger = await importPeople(await createWorkspace(database), people);
  expect(await read(stranger)).toEqual([{}, {}]);
});

test('a founder that came back in a file keeps the source in the next file too', async () => {
  const workspaceId = await createWorkspace(database);
  const { sheetId } = await findFounder(workspaceId);
  const people = [['Ada Lane', 'ada@gmail.com', 'Noor']];
  await importPeople(workspaceId, people);
  await purgeList(workspaceId, sheetId);

  const listId = await importPeople(workspaceId, people);

  expect((await readCells(listId)).map(({ origins }) => origins)).toEqual([
    { name: nameSource, work_email: emailSource },
  ]);
});

test('a name from a people search is no founder name', async () => {
  const workspaceId = await createWorkspace(database);
  const people = [['Ada Lane', 'ada@lane.example', 'Noor']];
  const searchedId = await importPeople(workspaceId, people);
  const name = (await listLiveColumns(database, searchedId)).find(({ field }) => field === 'name');
  await database
    .update(sheetRows)
    .set({ origins: { [String(name?.key)]: peopleSearchOrigin } })
    .where(eq(sheetRows.sheetId, searchedId));

  const listId = await importPeople(workspaceId, people);

  expect((await readCells(listId)).map(({ origins }) => origins)).toEqual([{}]);
});
